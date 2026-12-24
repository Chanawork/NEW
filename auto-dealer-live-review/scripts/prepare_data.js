#!/usr/bin/env node
'use strict';
/**
 * 确定性数据组装引擎：把 后台只读 detail.json + 本地 transcript.txt + 模型 content.json 组装为固定模板 DATA。
 * 原则：
 *  - 所有指标、分数、漏斗、曲线、评论统计、排行、段号关联均由脚本计算，模型不得自填统计数字；
 *  - 所有逐字引用必须从转写原文中精确切出（子串匹配失败直接报错，绝不编造）；
 *  - 输出给 HTML 的 JSON 不含未脱敏原话副本、不含真实手机号/姓名/open_id，不在页面暴露内部编号。
 * 用法：node scripts/prepare_data.js --dir=<caseDir> [--data=<review_data.json 输出路径>] [--content=<content.json 路径>]
 */
const fs = require('fs');
const path = require('path');
const c = require('./lib/common');
const ep = require('./lib/evidence_prep');

const TYPE_LIB = c.readJSON(path.join(c.SKILL_ROOT, 'references', 'type-library.json'));
const TONE_STYLES = ['自然顾问式', '真诚稳重式', '有感染力的主播口播', '强营销促单式'];
const DIM_KEYS = ['P', 'I', 'L', 'O'];
const SIX_MODULE_KEYS = ['open', 'product', 'interact', 'objection', 'convert', 'rhythm'];

function assert(cond, msg) { if (!cond) throw new Error(msg); }
function isStr(s) { return typeof s === 'string' && s.trim().length > 0; }
function requireStr(v, label) { assert(isStr(v), '缺少必填文本字段：' + label); return v.trim(); }

// 可见文本格式化：金额取整（¥512.75 -> ¥513），百分比保留 1 位小数，百分点保留 1 位小数。
// 不碰 1.5T / 2.0T / L2 等参数，也不用于逐字原话与悬停 ? 精确原值批注。
function fmtVisible(s) {
  if (typeof s !== 'string') return s;
  let out = s;
  out = out.replace(/¥\s*(\d+(?:,\d{3})*(?:\.\d+)?)/g, (_, n) => '¥' + Math.round(Number(n.replace(/,/g, ''))).toLocaleString('en-US'));
  out = out.replace(/(\d+(?:\.\d+)?)\s*个百分点/g, (_, n) => Number(n).toFixed(1) + ' 个百分点');
  out = out.replace(/(\d+(?:\.\d+)?)%/g, (_, n) => Number(n).toFixed(1) + '%');
  return out;
}
function escHtml(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function main() {
  const args = c.parseArgs(process.argv.slice(2));
  const caseDir = path.resolve(args.dir || args._[0] || '.');
  const detailPath = path.join(caseDir, 'detail.json');
  const transcriptPath = args.transcript || path.join(caseDir, 'transcript.txt');
  const contentPath = args.content || path.join(caseDir, 'content.json');
  for (const p of [detailPath, transcriptPath, contentPath]) assert(fs.existsSync(p), '缺少输入文件：' + p);

  const detail = c.readJSON(detailPath);
  const content = c.readJSON(contentPath);
  const lineObjs = ep.loadTranscriptLines(c.readText(transcriptPath));
  assert(lineObjs.length > 0, '转写文本为空');

  const room = (detail.info && detail.info.data && detail.info.data.room) || {};
  const owner = room.owner_info || {};
  const startTs = Number(room.start_time) || 0;
  const endTs = Number(room.end_time) || startTs;
  const replayStartTs = Number(detail.replayStartTs) || startTs;
  const accountName = owner.account_name || owner.dy_nickname || '门店官方账号';
  const roomTitle = room.title || '';

  // ---------- 昵称/同事脱敏映射（只处理模型显式列出的口播念出昵称与同事姓名 + 手机号） ----------
  const maskPairs = [];
  for (const m of (Array.isArray(content.maskNames) ? content.maskNames : [])) {
    if (!m || !isStr(m.text)) continue;
    const as = m.as && isStr(m.as) ? m.as : '某观众（昵称已隐去）';
    maskPairs.push([String(m.text).trim(), as]);
  }
  maskPairs.sort((a, b) => Array.from(b[0]).length - Array.from(a[0]).length);
  function maskText(t) {
    let s = String(t == null ? '' : t);
    for (const [from, to] of maskPairs) {
      if (from.length >= 2 && s.includes(from)) s = s.split(from).join(to);
    }
    return c.maskPhoneInText(s);
  }

  // ---------- 评论与私信证据（全部由脚本统计） ----------
  const cm = ep.prepareComments(detail, replayStartTs);
  const { byKey: ov, configMap: ovConfigMap } = ep.mapByKey(detail.overviewCfg, (detail.overview && detail.overview.data && detail.overview.data.data_map) || {});
  function ovNum(key, fallback) { return ep.parseMetricNum(ov[key], fallback == null ? null : fallback); }
  const cv = ep.buildCurve(detail, replayStartTs);
  const curve = cv.curve;

  const imList = (detail.imAnalysis && detail.imAnalysis.data && detail.imAnalysis.data.im_msg_analysis_detail_list) || [];
  const imSessions = imList.length || ovNum('chat_uv', 0);
  const imOpen = imList.filter(x => Number(x.msg_cnt || 0) > 0).length;
  const imOpenMsgs = imList.reduce((acc, x) => acc + Number(x.msg_cnt || 0), 0);
  const cluesRaw = (detail.clues && detail.clues.data && detail.clues.data.clue_list) || [];
  const cluePaths = {};
  cluesRaw.forEach(cl => { const k = cl.retention_path || '其他路径'; cluePaths[k] = (cluePaths[k] || 0) + 1; });

  // ---------- KPI 核心数值与参考线 ----------
  const watchUv = ovNum('watch_uv', 0);
  const watchCount = ovNum('watch_count', 0);
  const showUv = ovNum('show_uv', 0);
  const cost = ovNum('cost', 0);
  const costRawStr = ov.cost !== undefined && ov.cost !== null ? String(ov.cost) : String(cost);
  const wdSec = Math.round(ovNum('watch_duration', 0) || 0);
  const chatUv = ovNum('chat_uv', imSessions);
  const clueUv = ovNum('clue_uv', 0);
  const formCount = ovNum('form_count', 0);
  const wmClick = ovNum('windmill_click_count', 0);
  const wmShow = ovNum('windmill_show_count', 0);
  const cardClick = ovNum('card_click_count', 0);
  const cardShow = ovNum('card_show_count', 0);
  const interUv = ovNum('interaction_uv', 0);
  const likeUv = ovNum('like_uv', 0);
  const likeCount = ovNum('like_count', 0);
  const commentUv = ovNum('comment_uv', 0);
  const commentCount = ovNum('comment_count', 0);
  const likeRatioRaw = ov.like_ratio !== undefined ? String(ov.like_ratio) : (watchUv ? (likeUv / watchUv * 100).toFixed(2) + '%' : '—');
  const commentRatioRaw = ov.comment_ratio !== undefined ? String(ov.comment_ratio) : (watchUv ? (commentUv / watchUv * 100).toFixed(2) + '%' : '—');
  const showRatioRaw = ov.show_uv_ratio !== undefined ? String(ov.show_uv_ratio) : (showUv ? (watchUv / showUv * 100).toFixed(2) + '%' : '—');
  const interRatioRaw = ov.interaction_ratio !== undefined ? String(ov.interaction_ratio) : (watchUv ? (interUv / watchUv * 100).toFixed(2) + '%' : '—');
  const wmRatioRaw = ov.windmill_click_count_windmill_show_count_ratio !== undefined ? String(ov.windmill_click_count_windmill_show_count_ratio) : (wmShow ? (wmClick / wmShow * 100).toFixed(2) + '%' : '—');
  const leadRatioRaw = ov.clue_uv_watch_uv_ratio !== undefined ? String(ov.clue_uv_watch_uv_ratio) : (watchUv ? (clueUv / watchUv * 100).toFixed(2) + '%' : '—');

  const enterPct = showUv > 0 ? (watchUv / showUv * 100) : 0;
  const interPct = watchUv > 0 ? (interUv / watchUv * 100) : 0;
  const wmPct = wmShow > 0 ? (wmClick / wmShow * 100) : 0;
  const leadPct = watchUv > 0 ? (clueUv / watchUv * 100) : 0;
  const interToLeadPct = interUv > 0 ? (clueUv / interUv * 100) : 0;

  const enterPass = enterPct >= 3;
  const interPass = interPct >= 3;
  const wmPass = wmPct >= 4;
  const leadPass = leadPct >= 1.5;
  const wdPass = wdSec >= 30;

  function diffPctText(pct, std, pass) {
    const d = Math.abs(pct - std).toFixed(1);
    return (pass ? '高于参考线 ' : '低于参考线 ') + d + ' 个百分点';
  }
  const kpiRow1 = [
    { name: '场观', value: c.fmtInt(watchUv) + ' 人', sub: `观看 ${c.fmtInt(watchCount)} 次 · 曝光 ${c.fmtInt(showUv)} 人`, tip: `场观取直播大屏「累计观看人数」${c.fmtInt(watchUv)} 人（进入直播间人数），观看次数 ${c.fmtInt(watchCount)} 次，曝光人数 ${c.fmtInt(showUv)} 人。本报告统一使用直播大屏概览口径。` },
    { name: '投流消耗', value: '¥' + c.fmtInt(cost), sub: `付费流量占比 ${fmtVisible(String(ov.promotion_traffic_ratio || '—'))}（按人数）`, tip: `直播大屏「消耗」指标，包含千川、本地推、巨量广告、抖加等扣费（品牌广告扣费不在内），原始精确值为 ¥${costRawStr}。页面展示按统一规则取整为 ¥${c.fmtInt(cost)} 供阅读，此处保留分位方便对账。` },
    { name: '私信量', value: c.fmtInt(chatUv) + ' 人', sub: `用户实际开口 ${c.fmtInt(imOpen)} 人`, tip: `直播大屏「私信人数」：本场产生私信会话的人数，包含用户没开口、被商家主动问候触发的情况。私信会话明细共 ${imSessions} 个会话，其中 ${imSessions - imOpen} 个用户消息数为 0，用户真正开口发消息的有 ${imOpen} 人（合计发出 ${imOpenMsgs} 条用户消息）。` },
    { name: '线索量', value: c.fmtInt(clueUv) + ' 人', sub: (clueUv > 0 && Object.keys(cluePaths).length === 1 ? `全部来自${Object.keys(cluePaths)[0]}` : `线索来源：${Object.entries(cluePaths).map(([k, v]) => k + ' ' + v).join('、') || '无明细'}`) + ` · 表单提交 ${c.fmtInt(formCount)}`, danger: !leadPass, tip: `取大屏「全场景商机数」${c.fmtInt(clueUv)} 人。表单提交数为 ${c.fmtInt(formCount)}；线索明细路径分布：${Object.entries(cluePaths).map(([k, v]) => k + ' ' + v + ' 人').join('，') || '无明细'}。为保护隐私，页面不展示客户手机号与姓名。` },
    { name: 'CPL', value: clueUv > 0 ? ('¥' + c.fmtInt(cost / clueUv)) : '—', sub: clueUv > 0 ? '每 1 条线索的广告成本' : '线索为 0，CPL 无法计算', danger: !leadPass, tip: clueUv > 0 ? `CPL（线索成本）= 广告消耗 ÷ 全场景商机数 = ${costRawStr} ÷ ${c.fmtInt(clueUv)} = ${(cost / clueUv).toFixed(2)} 元/条（页面展示取整为 ¥${c.fmtInt(cost / clueUv)}）。` : '全场全场景线索数为 0，按不编造规则 CPL 显示“—”，不以 0 冒充。' }
  ];
  if (leadPass) { kpiRow1[3].danger = false; kpiRow1[4].danger = false; }

  const kpiRow2 = [
    { name: '人均观看时长', value: c.fmtInt(wdSec) + ' 秒', std: '≥ 30 秒', pass: wdPass, diff: (wdPass ? '高于参考线 ' : '低于参考线 ') + Math.abs(wdSec - 30) + ' 秒', sub: '全部观看时长 ÷ 观看人数', tip: `人均观看时长 = 全部观看总时长 ÷ 观看人数，直播大屏原值为 ${ov.watch_duration || wdSec} 秒（俗称停留时长）。参考标准 ≥30 秒为给定的运营参考线。` },
    { name: '曝光进入率', value: c.pct1(enterPct), std: '≥ 3.0%', pass: enterPass, diff: diffPctText(enterPct, 3, enterPass), sub: `进入 ${c.fmtInt(watchUv)} 人 ÷ 曝光 ${c.fmtInt(showUv)} 人`, tip: `曝光进入率 = 累计观看人数 ÷ 直播期间累计曝光人数 = ${c.fmtInt(watchUv)} ÷ ${c.fmtInt(showUv)} = ${(enterPct).toFixed(2)}%（后台原始展示值为 ${showRatioRaw}）。参考标准 ≥3.0% 为运营参考线，非平台官方考核线。` },
    { name: '互动率', value: c.pct1(interPct), std: '≥ 3.0%', pass: interPass, diff: diffPctText(interPct, 3, interPass), sub: `互动 ${c.fmtInt(interUv)} 人${commentUv * 2 < interUv ? '，但评论仅 ' + c.fmtInt(commentUv) + ' 人' : ' · 评论 ' + c.fmtInt(commentUv) + ' 人'}`, tip: `互动率 = 发生分享、点赞、评论的去重人数 ÷ 累计观看人数 = ${c.fmtInt(interUv)} ÷ ${c.fmtInt(watchUv)} = ${interPct.toFixed(2)}%（后台值 ${interRatioRaw}）。其中点赞人数 ${c.fmtInt(likeUv)} 人，评论人数 ${c.fmtInt(commentUv)} 人（评论率 ${commentRatioRaw}），注意判断互动是否靠点赞撑起。` },
    { name: '小风车点击率', value: c.pct1(wmPct), std: '≥ 4.0%', pass: wmPass, diff: diffPctText(wmPct, 4, wmPass), sub: `点击 ${c.fmtInt(wmClick)} 次 ÷ 展示 ${c.fmtInt(wmShow)} 次`, tip: `小风车点击率 = 小风车点击次数 ÷ 小风车展示次数 = ${c.fmtInt(wmClick)} ÷ ${c.fmtInt(wmShow)} = ${wmPct.toFixed(2)}%（后台值 ${wmRatioRaw}；只统计小风车次数、不含讲解卡）。参考标准 ≥4.0% 为运营参考线。` },
    { name: '留资率', value: c.pct1(leadPct), std: '≥ 1.5%', pass: leadPass, diff: diffPctText(leadPct, 1.5, leadPass), sub: `线索 ${c.fmtInt(clueUv)} 人 ÷ 场观 ${c.fmtInt(watchUv)} 人`, tip: `留资率 = 全场景商机数 ÷ 累计观看人数 = ${c.fmtInt(clueUv)} ÷ ${c.fmtInt(watchUv)} = ${leadPct.toFixed(2)}%（后台「线索转化率」展示为 ${leadRatioRaw}），参考标准 ≥1.5%。小风车表单直接提交为 ${c.fmtInt(formCount)} 人。` }
  ];

  // ---------- 评分（取消权重；问题 −5、确认违规 −3、优秀 +1；同类整场只计一次） ----------
  const probByType = new Map();
  for (const t of TYPE_LIB.problemTypes) probByType.set(t.code, t);
  const goodByType = new Map();
  for (const t of TYPE_LIB.goodTypes) goodByType.set(t.code, t);

  // 段范围先按行号建好，供计算卡片 segNos 与评论跳转
  assert(Array.isArray(content.segments) && content.segments.length > 0, 'content.segments 不能为空');
  const rawSegs = content.segments.map((s, i) => {
    const st = Number(s.startLine), en = Number(s.endLine);
    assert(Number.isInteger(st) && Number.isInteger(en) && st >= 1 && en >= st && en <= lineObjs.length, `第 ${i + 1} 个语义段行号范围不合法：${st}-${en}`);
    return { topic: fmtVisible(maskText(requireStr(s.topic, `segments[${i}].topic`))), tag: s.tag || '中性', module: s.module || 'product', note: fmtVisible(maskText(requireStr(s.note, `segments[${i}].note`))), startLine: st, endLine: en };
  }).sort((a, b) => a.startLine - b.startLine).map((s, i) => {
    const l1 = lineObjs[s.startLine - 1], l2 = lineObjs[s.endLine - 1];
    const text = maskText(lineObjs.slice(s.startLine - 1, s.endLine).map(l => l.text).join(' '));
    return Object.assign({}, s, {
      no: i + 1,
      relRange: c.mmss(l1.s) + '–' + c.mmss(l2.e),
      bjRange: bjFromRel(l1.s) + '–' + bjFromRel(l2.e),
      text,
      problemIds: [],
      goodIds: []
    });
  });

  function bjFromRel(relSec) { return c.tsToHMS(replayStartTs + Math.floor(relSec)); }
  function segNoForLine(ln) {
    for (const s of rawSegs) { if (ln >= s.startLine && ln <= s.endLine) return s.no; }
    let best = rawSegs[0].no;
    for (const s of rawSegs) { if (s.startLine <= ln) best = s.no; }
    return best;
  }
  function segNoForRelSec(relSec) {
    for (const s of rawSegs) {
      const l1 = lineObjs[s.startLine - 1], l2 = lineObjs[s.endLine - 1];
      if (relSec >= l1.s - 2 && relSec <= l2.e + 12) return s.no;
    }
    let best = rawSegs[0].no;
    for (const s of rawSegs) { if (lineObjs[s.startLine - 1].s <= relSec) best = s.no; }
    return best;
  }

  function extractRange(q, label) {
    requireStr(q.start, label + '.start');
    requireStr(q.end, label + '.end');
    for (let i = 0; i < lineObjs.length; i++) {
      if (!lineObjs[i].text.includes(q.start)) continue;
      for (let j = i; j < lineObjs.length && j - i <= 6; j++) {
        if (!lineObjs[j].text.includes(q.end)) continue;
        let txt = '';
        for (let k = i; k <= j; k++) txt += (k > i ? ' ' : '') + lineObjs[k].text;
        const aPos = txt.indexOf(q.start);
        const ePos = txt.indexOf(q.end, aPos);
        if (ePos < 0) continue;
        const exactEnd = ePos + q.end.length;
        const slice = txt.slice(aPos, exactEnd);
        const ratio = Math.min(1, Math.max(0, lineObjs[i].text.indexOf(q.start) / Math.max(1, lineObjs[i].text.length)));
        const relStart = lineObjs[i].s + ratio * (lineObjs[i].e - lineObjs[i].s);
        const out = {
          text: maskText(slice),
          lineStart: lineObjs[i].no,
          lineEnd: lineObjs[j].no,
          relRange: c.mmss(lineObjs[i].s) + '–' + c.mmss(lineObjs[j].e),
          approxRel: c.mmss(relStart),
          bj: bjFromRel(relStart)
        };
        if (q.label && isStr(q.label)) out.label = maskText(q.label.trim());
        return { resolved: out, lineStart: out.lineStart, segNo: segNoForLine(out.lineStart) };
      }
    }
    throw new Error(`${label} 的原话锚点在转写中找不到精确匹配（禁止编造或改写原话）：start=${JSON.stringify(q.start).slice(0, 80)} end=${JSON.stringify(q.end).slice(0, 80)}。请回 transcript.txt 复制连续原文子串（起止子串之间跨度不超过 7 行）。`);
  }

  const problemsInput = Array.isArray(content.problems) ? content.problems : [];
  const goodsInput = Array.isArray(content.goods) ? content.goods : [];
  assert(problemsInput.length <= 20, '问题卡数量不能超过 20 个类型库上限');
  assert(goodsInput.length <= 12, '优秀卡数量不能超过 12 个类型库上限');

  const usedPTypes = new Set();
  const problems = problemsInput.map((p, idx) => {
    const t = probByType.get(p.typeCode);
    assert(t, `problems[${idx}] 的 typeCode 不在类型库中：${p.typeCode}（只能从 references/type-library.json 的 20 个问题类型中选）`);
    assert(!usedPTypes.has(p.typeCode), `问题类型 ${p.typeCode} 重复建卡：同一类型整场只建一张主卡，同类复现写进 recurrence 字段`);
    usedPTypes.add(p.typeCode);

    const mods = Array.isArray(p.modules) ? [...new Set(p.modules.filter(m => SIX_MODULE_KEYS.includes(m)))] : [];
    assert(mods.length > 0, `问题卡 ${p.typeCode} 的 modules 必须至少包含一个业务模块 key（open/product/interact/objection/convert/rhythm）`);
    const primaryModule = mods.includes(p.primaryModule) ? p.primaryModule : mods[0];

    const isViolation = p.isViolation === true;
    const quotes = (Array.isArray(p.quotes) ? p.quotes : []).map((q, qi) => extractRange(q, `problems[${p.typeCode}].quotes[${qi}]`));
    const segNos = [...new Set(quotes.map(q => q.segNo))];

    let commentPairs = null;
    if (p.commentEvidence) {
      assert(Array.isArray(p.commentPairs) && p.commentPairs.length > 0, `书面证据卡 ${p.typeCode} 的 commentPairs 不能为空`);
      commentPairs = p.commentPairs.map((cp, ci) => {
        const qCmt = cm.audience.find(a => a.idx === Number(cp.qIdx));
        assert(qCmt, `commentPairs[${ci}].qIdx=${cp.qIdx} 在观众评论索引中不存在（请查 comments_index.txt 的 [#数字]）`);
        let rCmt = null;
        if (cp.replyBj) rCmt = cm.merchants.find(m => m.bj === cp.replyBj) || null;
        if (!rCmt) rCmt = cm.merchants.find(m => m.ts >= qCmt.ts && m.ts - qCmt.ts <= 180) || null;
        return {
          question: { bj: qCmt.bj, nick: qCmt.label, text: maskText(qCmt.text) },
          reply: rCmt ? { bj: rCmt.bj, nick: '门店官方账号', text: maskText(rCmt.text) } : { bj: '未检索到', nick: '门店官方账号', text: '该提问后 3 分钟内未检索到官方书面回复' },
          _relSec: qCmt.relSec
        };
      });
      for (const cp of commentPairs) { const sn = segNoForRelSec(cp._relSec); if (!segNos.includes(sn)) segNos.push(sn); }
      commentPairs.forEach(cp => { delete cp._relSec; });
      assert(quotes.length > 0 || commentPairs.length > 0, `问题卡 ${p.typeCode} 必须至少有原话摘录或书面评论对照`);
    }
    assert(quotes.length > 0 || (commentPairs && commentPairs.length > 0), `问题卡 ${p.typeCode} 必须提供 quotes 原话锚点`);
    assert(segNos.length > 0, `问题卡 ${p.typeCode} 未能关联到任何语义段`);

    assert(Array.isArray(p.rewrites) && p.rewrites.length === 4, `问题卡 ${p.typeCode} 必须给齐 4 种口吻的 rewrites（按固定顺序 4 个字符串数组）`);
    const rewrites = p.rewrites.map((rw, ri) => {
      const text = typeof rw === 'string' ? rw.trim() : (rw && typeof rw.text === 'string' ? rw.text.trim() : '');
      assert(text.length >= 10, `问题卡 ${p.typeCode} 第 ${ri + 1} 种口吻话术为空或过短`);
      assert(!/\d{5,}|\d+(?:\.\d+)?\s*(?:万|元|块)/.test(text), `问题卡 ${p.typeCode} 第 ${ri + 1} 种改写话术中出现了具体金额数字，未知价格/优惠/补贴一律改用【口播前核对：…】占位，禁止编造数字：${text.slice(0, 60)}`);
      return { style: TONE_STYLES[ri], text: fmtVisible(maskText(text)) };
    });
    const recIdx = Number.isInteger(p.recommended) && p.recommended >= 0 && p.recommended < 4 ? p.recommended : 0;
    const points = (Array.isArray(p.points) ? p.points : []).filter(isStr).map(x => fmtVisible(maskText(x.trim())));
    assert(points.length >= 2, `问题卡 ${p.typeCode} 的 points 提升要点至少 2 条`);

    const dim = t.dim;
    return {
      id: 'W' + (idx + 1), // 仅内部 DOM id，不在页面文字露出
      typeCode: p.typeCode,
      dim,
      dimName: TYPE_LIB.dims[dim].name,
      dimScoreDelta: isViolation ? -3 : -5,
      isViolation,
      deltaBadge: isViolation ? '−3 分' : '−5 分',
      type: t.name,
      modules: mods,
      primaryModule,
      quotes: quotes.map(q => ({ resolved: q.resolved, label: q.resolved.label })),
      commentEvidence: !!p.commentEvidence,
      commentPairs: commentPairs || undefined,
      contextSummary: fmtVisible(maskText(requireStr(p.contextSummary, `problems[${p.typeCode}].contextSummary`))),
      diagnosis: fmtVisible(maskText(requireStr(p.diagnosis, `problems[${p.typeCode}].diagnosis`))),
      recurrence: fmtVisible(maskText(p.recurrence || '本场未单列其他复现时间点，主锚点如上。')),
      evidenceSignal: fmtVisible(maskText(p.evidenceSignal || '— / 本场缺少可用的分钟级旁证数据')),
      sideEvidenceNote: fmtVisible(maskText(p.sideEvidenceNote || '旁证只作展示，不额外加减分。')),
      extraTemplate: p.extraTemplate ? fmtVisible(maskText(p.extraTemplate)) : '',
      complianceFlag: p.complianceFlag ? fmtVisible(maskText(p.complianceFlag)) : '',
      changes: '', // 评分算完后统一填
      recommended: recIdx,
      rewrites,
      points,
      segNos,
      shortNote: fmtVisible(maskText(requireStr(p.shortNote, `problems[${p.typeCode}].shortNote`)))
    };
  });

  const usedGTypes = new Set();
  const goods = goodsInput.map((g, idx) => {
    const t = goodByType.get(g.typeCode);
    assert(t, `goods[${idx}] 的 typeCode 不在优秀类型库中：${g.typeCode}`);
    assert(!usedGTypes.has(g.typeCode), `优秀类型 ${g.typeCode} 重复建卡：同一优秀类型整场只加一次，复现写进 recurrence`);
    usedGTypes.add(g.typeCode);
    const mods = Array.isArray(g.modules) ? [...new Set(g.modules.filter(m => SIX_MODULE_KEYS.includes(m)))] : [];
    assert(mods.length > 0, `优秀卡 ${g.typeCode} 的 modules 不合法`);
    const primaryModule = mods.includes(g.primaryModule) ? g.primaryModule : mods[0];
    const quotes = (Array.isArray(g.quotes) ? g.quotes : []).map((q, qi) => extractRange(q, `goods[${g.typeCode}].quotes[${qi}]`));
    assert(quotes.length > 0, `优秀卡 ${g.typeCode} 必须提供 quotes 原话锚点`);
    const segNos = [...new Set(quotes.map(q => q.segNo))];
    const template = requireStr(g.template, `goods[${g.typeCode}].template`);
    assert(!/\d{5,}|\d+(?:\.\d+)?\s*(?:万|元|块)/.test(template), `优秀卡 ${g.typeCode} 的句式模板中出现具体金额数字，请用【变量位】或【口播前核对：…】替代`);
    return {
      id: 'E' + (idx + 1),
      typeCode: g.typeCode,
      dim: t.dim,
      dimName: TYPE_LIB.dims[t.dim].name,
      dimScoreDelta: 1,
      type: t.name,
      modules: mods,
      primaryModule,
      quotes: quotes.map(q => ({ resolved: q.resolved, label: q.resolved.label })),
      contextSummary: fmtVisible(maskText(requireStr(g.contextSummary, `goods[${g.typeCode}].contextSummary`))),
      goodWhy: fmtVisible(maskText(requireStr(g.goodWhy, `goods[${g.typeCode}].goodWhy`))),
      template: fmtVisible(maskText(template)),
      variables: maskText(requireStr(g.variables, `goods[${g.typeCode}].variables`)),
      boundary: fmtVisible(maskText(requireStr(g.boundary, `goods[${g.typeCode}].boundary`))),
      recurrence: fmtVisible(maskText(g.recurrence || '主锚点如上。')),
      segNos,
      shortNote: fmtVisible(maskText(requireStr(g.shortNote, `goods[${g.typeCode}].shortNote`)))
    };
  });

  // 双向关联：语义段 ↔ 话术卡
  for (const p of problems) for (const sn of p.segNos) { const s = rawSegs[sn - 1]; if (s && !s.problemIds.includes(p.id)) s.problemIds.push(p.id); }
  for (const g of goods) for (const sn of g.segNos) { const s = rawSegs[sn - 1]; if (s && !s.goodIds.includes(g.id)) s.goodIds.push(g.id); }

  // 维度与综合分
  const insufficientDims = Array.isArray(content.insufficientDims) ? content.insufficientDims.filter(k => DIM_KEYS.includes(k)) : [];
  const dimConclusions = (content.scoresExtra && content.scoresExtra.conclusions) || content.dimConclusions || {};
  let totalDeduct = 0, bonusSum = 0, probTypeTotal = 0, probDeductSum = 0, violDeductSum = 0;
  const dims = DIM_KEYS.map(dk => {
    const ps = problems.filter(p => p.dim === dk);
    const gs = goods.filter(g => g.dim === dk);
    const violCount = ps.filter(p => p.isViolation).length;
    const probCount = ps.length - violCount;
    const deduct = ps.reduce((acc, p) => acc + (p.isViolation ? 3 : 5), 0);
    const bonus = gs.length;
    const insufficient = insufficientDims.includes(dk);
    const score = insufficient ? '暂不出分' : Math.max(0, Math.min(100, 100 - deduct + bonus));
    totalDeduct += deduct; bonusSum += bonus; probTypeTotal += ps.length; probDeductSum += probCount * 5; violDeductSum += violCount * 3;
    const calc = insufficient ? '证据不足，暂不出分' : `100 − ${deduct} + ${bonus} = ${score}`;
    const conclusion = dimConclusions[dk] ? fmtVisible(maskText(String(dimConclusions[dk]))) : '—';
    return { key: dk, name: TYPE_LIB.dims[dk].name, score, problems: ps.length, goods: gs.length, deduct: -deduct, bonus, calc, typesBad: ps.map(p => p.type), badDeltas: ps.map(p => p.isViolation ? '−3' : '−5'), typesGood: gs.map(g => g.type), conclusion };
  });

  // 填充每张卡的 changes 文案
  for (const p of problems) {
    const d = dims.find(x => x.key === p.dim);
    p.changes = `${d.name}：该类型整场计 1 次，${p.isViolation ? '违规扣 −3' : '扣 −5'} 分（本维度共 ${d.problems} 类问题${d.bonus ? '、加 ' + d.bonus + ' 类优秀' : ''}，${d.score === '暂不出分' ? '证据不足暂不出分' : '得 ' + d.score + ' 分'}）`;
  }

  const anyInsufficient = dims.some(d => d.score === '暂不出分');
  const netDeduct = totalDeduct - bonusSum;
  const total = anyInsufficient ? '暂不出分' : Math.max(0, Math.min(100, 100 - netDeduct));
  const violTypeCount = problems.filter(p => p.isViolation).length;
  const summaryLine1 = anyInsufficient
    ? '部分维度缺少必要证据：按规则该维度与综合分均暂不出分，不用 100 或 0 补位、不重新分配权重；其余可评维度照常展示。'
    : (violTypeCount > 0
      ? `累计扣分 ${totalDeduct} 分（${probTypeTotal - violTypeCount} 个普通问题类型扣 ${probDeductSum} 分、${violTypeCount} 类确认违规扣 ${violDeductSum} 分），优秀加 ${bonusSum} 分抵扣后净扣 ${netDeduct} 分；四维不乘权重。`
      : `累计问题扣 ${totalDeduct} 分（${probTypeTotal} 个问题类型 × 5 分，违规扣 0 分），优秀加 ${bonusSum} 分抵扣后净扣 ${netDeduct} 分；四维不乘权重。`);
  const scoreNote = (wmPass && leadPass)
    ? '口播行为分与转化结果分开看：本场小风车点击率与留资率均达参考线，仍需结合投放成本与后续到店转化复核。'
    : '口播行为分与转化结果分开看：四维分数不等于留资效果，小风车点击率与留资率请对照上方参考线一起看。';
  const scores = {
    total, totalDeduct, bonusSum, netDeduct, probTypeTotal,
    formulaText: anyInsufficient ? '存在证据不足维度，暂不出综合分' : `100 −（${totalDeduct} − ${bonusSum}）= ${total}`,
    summaryLine1, scoreNote, dims
  };

  // ---------- 直播大屏 4 组指标 ----------
  const over1m = ovNum('watch_count_over1m', 0);
  const maxOn = Math.round(ovNum('max_watch_uv_by_minute_max', 0) || 0);
  const avgOn = Math.round(ovNum('max_watch_uv_by_minute_avg', 0) || 0);
  const naturalRatioRaw = ov.natural_traffic_ratio !== undefined ? String(ov.natural_traffic_ratio) : '—';
  const promoRatioRaw = ov.promotion_traffic_ratio !== undefined ? String(ov.promotion_traffic_ratio) : '—';
  const naturalPctNum = ep.parseMetricNum(ov.natural_traffic_ratio, null);
  const promoPctNum = ep.parseMetricNum(ov.promotion_traffic_ratio, null);
  const screenGroups = [
    { title: '流量规模与停留', items: [
      { name: '曝光人数', val: c.fmtInt(showUv), tip: `直播大屏「曝光人数」指标（去重人数）。曝光次数为 ${c.fmtInt(ovNum('show_count', 0))} 次。` },
      { name: '场观（累计观看人数）', val: c.fmtInt(watchUv), tip: `进入直播间人数。看过人数（含推荐预览未进入）为 ${c.fmtInt(ovNum('preview_uv', 0))} 人。` },
      { name: '观看次数', val: c.fmtInt(watchCount), tip: '累计观看次数（非去重人数）。' },
      { name: '最高 / 平均在线', val: `${maxOn} / ${avgOn}`, tip: `大屏「最高在线人数」${maxOn} 人、「平均在线」${avgOn} 人。下方曲线在线序列取趋势接口每分钟口径，均值约 ${curve.length ? (curve.reduce((a, b) => a + b.on, 0) / curve.length).toFixed(1) : 0} 人，两者统计口径略有差异，分别按原值展示。` },
      { name: '人均观看时长', val: c.fmtInt(wdSec) + ' 秒', tip: `所有人观看总时长除以观看人数，大屏原始记录为 ${ov.watch_duration || wdSec} 秒。` },
      { name: '自然 / 付费占比', val: `${fmtVisible(naturalRatioRaw)} / ${fmtVisible(promoRatioRaw)}`, tip: `按观看人数口径的自然流量占比（原值 ${naturalRatioRaw}）与付费流量占比（原值 ${promoRatioRaw}）。` }
    ]},
    { title: '互动与内容反馈', items: [
      { name: '互动人数（互动率）', val: `${c.fmtInt(interUv)}（${fmtVisible(interRatioRaw)}）`, tip: `发生分享、点赞、评论的去重人数及占累计观看人数比例（精确比值 ${interPct.toFixed(2)}%）。` },
      { name: '点赞人数 / 次数', val: `${c.fmtInt(likeUv)} / ${c.fmtInt(likeCount)}`, tip: `点赞人数 ${c.fmtInt(likeUv)} 人、点赞次数 ${c.fmtInt(likeCount)} 次（大屏概览口径），点赞率 ${likeRatioRaw}。` },
      { name: '评论人数 / 次数', val: `${c.fmtInt(commentUv)} / ${c.fmtInt(commentCount)}`, tip: `大屏评论人数 ${c.fmtInt(commentUv)} 人、评论次数 ${c.fmtInt(commentCount)} 次。评论明细接口返回 ${cm.all.length} 条记录，其中官方账号回复 ${cm.merchants.length} 条、观众发言 ${cm.audience.length} 条（去重观众 ${cm.commentSummary.audienceUsers} 人）。` },
      { name: '涨粉量', val: c.fmtInt(ovNum('follow_uv', 0)), tip: `大屏涨粉量 ${c.fmtInt(ovNum('follow_uv', 0))} 人，涨粉率 ${fmtVisible(String(ov.follow_ratio || '—'))}（原值 ${ov.follow_ratio || '—'}）。` }
    ]},
    { title: '组件点击与留资', items: [
      { name: '小风车展示 / 点击', val: `${c.fmtInt(wmShow)} / ${c.fmtInt(wmClick)}`, tip: `小风车展示 ${c.fmtInt(wmShow)} 次、点击 ${c.fmtInt(wmClick)} 次（仅统计小风车，不含讲解卡）。` },
      { name: '小风车点击率', val: c.pct1(wmPct), hot: !wmPass, tip: `参考标准 ≥4.0%，本场精确值 ${wmPct.toFixed(2)}%（后台展示 ${wmRatioRaw}），${wmPass ? '已达参考线' : '低于参考线'}。` },
      { name: '卡片展示 / 点击', val: `${c.fmtInt(cardShow)} / ${c.fmtInt(cardClick)}`, tip: `讲解卡/卡片展示 ${c.fmtInt(cardShow)} 次、点击 ${c.fmtInt(cardClick)} 次，后台点击率 ${fmtVisible(String(ov.card_click_count_card_show_count_ratio || '—'))}（原值 ${ov.card_click_count_card_show_count_ratio || '—'}）。` },
      { name: '小风车&卡片点击人数', val: c.fmtInt(ovNum('windmill_card_click_uv', 0)) + ' 人', tip: `小风车和讲解卡合并去重点击人数 ${c.fmtInt(ovNum('windmill_card_click_uv', 0))} 人（人数口径，非次数口径）。` },
      { name: '表单提交数', val: c.fmtInt(formCount), tip: `小风车表单提交数 ${c.fmtInt(formCount)}（提交人数 ${c.fmtInt(ovNum('form_uv', formCount))} 人）。` },
      { name: '全场景线索数', val: c.fmtInt(clueUv) + ' 人', hot: !leadPass, tip: `全场景商机数 ${c.fmtInt(clueUv)} 人，后台线索转化率 ${leadRatioRaw}（线索÷场观精确比值 ${leadPct.toFixed(2)}%）。` }
    ]},
    { title: '私信与投放成本', items: [
      { name: '私信人数', val: c.fmtInt(chatUv) + ' 人', tip: '大屏私信人数：产生私信会话的人数，含商家主动问候触发。' },
      { name: '用户实际开口', val: c.fmtInt(imOpen) + ' 人', tip: `私信会话明细中用户消息数大于 0 的有 ${imOpen} 人（共发 ${imOpenMsgs} 条用户消息），其余 ${Math.max(0, imSessions - imOpen)} 个会话用户未发消息。` },
      { name: '广告消耗', val: '¥' + c.fmtInt(cost), tip: `大屏消耗指标，原始精确金额 ¥${costRawStr}（页面展示按规则取整）。` },
      { name: 'CPL（线索成本）', val: clueUv > 0 ? ('¥' + c.fmtInt(cost / clueUv)) : '—', hot: !leadPass, tip: clueUv > 0 ? `广告消耗 ÷ 全场景商机数 = ¥${costRawStr} ÷ ${c.fmtInt(clueUv)} = ¥${(cost / clueUv).toFixed(2)}（页面展示取整）。` : '线索数为 0，不计算 CPL。' }
    ]}
  ];

  // ---------- 流量来源横条与转化漏斗 ----------
  let trafficTip = `按观看人数口径：付费流量占 ${fmtVisible(promoRatioRaw)}、自然流量占 ${fmtVisible(naturalRatioRaw)}。`;
  const stTotals = (detail.trafficDetail && detail.trafficDetail.data && detail.trafficDetail.data.source_total) || [];
  const paidCntRow = stTotals.find(x => x.type === 'lp_screen_live_watch_count_std');
  const natCntRow = stTotals.find(x => x.type === 'lp_screen_live_watch_count_natural');
  if (paidCntRow && watchCount > 0) {
    const paidCnt = Number(paidCntRow.watch_account || 0), natCnt = natCntRow ? Number(natCntRow.watch_account || 0) : 0;
    trafficTip += `若按观看次数算：付费 ${c.fmtInt(paidCnt)} 次、自然 ${c.fmtInt(natCnt)} 次（付费约 ${pctOrDash(paidCnt / watchCount * 100)}）。`;
  }
  trafficTip += (promoPctNum != null && promoPctNum > 70) ? '本场自然流量底盘较弱，场观和在线较依赖付费投放进人，判断话术留人效果时须先考虑这个混杂因素。' : '判断话术效果时请同时结合自然与付费流量结构变化，避免单指标归因。';

  const trafficPaidW = promoPctNum != null ? Number(promoPctNum.toFixed(1)) : 0;
  const trafficNatW = naturalPctNum != null ? Number(naturalPctNum.toFixed(1)) : Math.max(0, Number((100 - trafficPaidW).toFixed(1)));
  const traffic = {
    tip: trafficTip,
    paidPct: fmtVisible(promoRatioRaw), naturalPct: fmtVisible(naturalRatioRaw),
    paidWidth: trafficPaidW, naturalWidth: trafficNatW,
    compNote: `组件补充：小风车展示 ${c.fmtInt(wmShow)} 次、点击 ${c.fmtInt(wmClick)} 次、表单 ${c.fmtInt(formCount)} 次`
  };
  function pctOrDash(n) { return n == null || isNaN(n) ? '—' : n.toFixed(1) + '%'; }

  const leadPathSingle = Object.keys(cluePaths).length === 1 ? Object.keys(cluePaths)[0] : null;
  const rateColor = pass => pass ? '#667085' : '#b42318';
  const funnelMain = [
    { label: '曝光人数', shortLabel: '曝光', val: showUv, text: c.fmtInt(showUv) + ' 人', barText: c.fmtInt(showUv), good: true, pxW: pxFor(showUv, showUv), rateFromPrev: '—', rateHtml: '<span style="color:#98a2b3;font-size:10.5px;">进房前曝光池</span>' },
    { label: '场观（累计观看人数）', shortLabel: '场观', val: watchUv, text: c.fmtInt(watchUv) + ' 人', barText: c.fmtInt(watchUv), good: enterPass, pxW: pxFor(watchUv, showUv), rateFromPrev: c.pct1(enterPct), rateHtml: `<div><b class="${enterPass ? 'plus' : 'minus'}">转化 ${c.pct1(enterPct)}</b></div><div style="color:#667085;font-size:10px;">标准 ≥3.0%</div>` },
    { label: '互动人数', shortLabel: '互动', val: interUv, text: c.fmtInt(interUv) + ' 人', barText: c.fmtInt(interUv), good: interPass, pxW: pxFor(interUv, showUv), rateFromPrev: c.pct1(interPct), rateHtml: `<div><b class="${interPass ? 'plus' : 'minus'}">转化 ${c.pct1(interPct)}</b></div><div style="color:#667085;font-size:10px;">标准 ≥3.0%</div>` },
    { label: '全场景线索人数', shortLabel: '线索', val: clueUv, text: c.fmtInt(clueUv) + ' 人', barText: c.fmtInt(clueUv), good: leadPass, pxW: pxFor(clueUv, showUv), rateFromPrev: c.pct1(interToLeadPct), rateHtml: `<div><b class="${leadPass ? 'plus' : 'minus'}">转化 ${c.pct1(interToLeadPct)}</b></div><div style="color:${rateColor(leadPass)};font-size:10px;">占场观 ${c.pct1(leadPct)}</div>` }
  ];
  function pxFor(v, maxV) { const l = Math.log10(Math.max(1, Number(v) || 1)); return l >= 4 ? 104 : (l >= 2.3 ? 62 : (l >= 1.2 ? 42 : 36)); }

  const funnelTip = `人数口径，依次对应：曝光人数（${c.fmtInt(showUv)} 人）→ 累计观看人数（${c.fmtInt(watchUv)} 人）→ 互动人数（${c.fmtInt(interUv)} 人）→ 全场景线索人数（${c.fmtInt(clueUv)} 人）。右侧转化率除最后一行外均为相对上一层转化；线索行转化 ${c.pct1(interToLeadPct)} 为互动转线索，下方标注占场观留资率（${c.pct1(leadPct)}）。条宽按数值分档示意，具体数值以文字为准。`;
  const failBottom = [];
  if (!wmPass) failBottom.push(`小风车点击（${c.pct1(wmPct)}）`);
  if (!leadPass) failBottom.push(`留资（${c.pct1(leadPct)}）`);
  const funnelBottomNote = failBottom.length
    ? `断点在${failBottom.join('与')}${enterPass ? '，不在进房（' + c.pct1(enterPct) + '）' : '（进房也未达标：' + c.pct1(enterPct) + '）'}。`
    : (enterPass ? '进房、小风车点击与留资均达参考线，重点继续核对线索有效性与成本。' : `末端转化达参考线，进房环节（${c.pct1(enterPct)}）低于 3.0% 参考线。`);

  // ---------- 画像漏斗（后台只有整数占比，不反推人数） ----------
  const kinds = (detail.profile && detail.profile.data && detail.profile.data.kind_list) || [];
  function getKindRows(kindKey, isCity) {
    const k = kinds.find(x => Number(x.kind_key) === kindKey);
    const arr = (k && k.detail_list) || [];
    return arr.map(x => {
      const rawName = String(x.detail_name || '');
      const name = rawName === 'unknown' ? '未知' : (kindKey === 2 && rawName === 'man' ? '男' : (kindKey === 2 && rawName === 'woman' ? '女' : rawName));
      const val = ep.parseMetricNum(x.detail_value, 0) || 0;
      return { name, val, pct: val.toFixed(1) + '%', dim: rawName === 'unknown' };
    }).filter(r => isCity ? (!r.dim && r.val > 0) : true);
  }
  const profileTipBase = '用户画像来自懂车云店本场画像接口。接口只返回四舍五入到个位的整数占比、未提供各分段人数绝对值，因此这里只展示占比、不用场观反推人数；按统一格式显示为 1 位小数（如 48.0%）。';
  const ageRows = getKindRows(1, false), genderRows = getKindRows(2, false), cityRows = getKindRows(4, true);
  const pn = content.profileNotes || {};
  function autoProfileNote(rows, kind) {
    if (!rows.length) return { sub: '暂无数据', note: '画像数据缺失' };
    if (kind === 'age') {
      const top = rows.slice().sort((a, b) => b.val - a.val)[0];
      return { sub: `${top.name.replace(/岁$/, '')} 为主力`, note: `占比最高年龄段为 ${top.name}（${top.pct}）。` };
    }
    if (kind === 'gender') {
      const m = rows.find(r => r.name === '男' || r.name === 'male') || rows[0];
      return { sub: `男性占 ${m.pct}`, note: `男性 ${m.pct}，其他分段合计 ${(100 - m.val).toFixed(1)}%。` };
    }
    const top5 = rows.slice(0, 5).reduce((a, r) => a + r.val, 0);
    return { sub: `首位 ${rows[0].name}`, note: `前 ${rows.length} 个城市合计 ${top5.toFixed(1)}%。` };
  }
  const profileFunnels = [
    { key: 'age', title: '年龄漏斗', rows: ageRows, raw: getKindRows(1, false) },
    { key: 'gender', title: '性别漏斗', rows: genderRows },
    { key: 'city', title: '城市漏斗', rows: cityRows }
  ].map((f, i) => {
    const kind = ['age', 'gender', 'city'][i];
    const auto = autoProfileNote(f.rows, kind);
    const custom = pn[kind] || {};
    const rawKind = (kinds.find(k => Number(k.kind_key) === [1, 2, 4][i]) || {}).detail_list || [];
    const rawStr = rawKind.map(x => `${x.detail_name === 'unknown' ? '未知' : x.detail_name} ${ep.parseMetricNum(x.detail_value, 0)}%`).join('、');
    return {
      key: f.key, title: f.title,
      sub: fmtVisible(maskText(custom.sub || auto.sub)),
      note: fmtVisible(maskText(custom.note || auto.note)),
      tip: profileTipBase + ` 后台原始分段占比：${rawStr || '无'}。`,
      rows: f.rows
    };
  });

  // ---------- 直播曲线 ----------
  const sumCm = curve.reduce((a, p) => a + p.cm, 0);
  const sumWm = curve.reduce((a, p) => a + p.wm, 0);
  const sumCl = curve.reduce((a, p) => a + p.cl, 0);
  const wmActive = curve.filter(p => p.wm > 0);
  const firstCl = curve.find(p => p.cl > 0);
  const maxOnCurve = curve.length ? Math.max(...curve.map(p => p.on)) : 0;
  const onStep = maxOnCurve <= 30 ? 5 : (maxOnCurve <= 100 ? 10 : 25);
  const curveMeta = {
    cmNote: `合计 ${c.fmtInt(sumCm)} 次`,
    wmNote: sumWm === 0 ? '全场无点击' : `仅 ${wmActive.length} 分钟有点击`,
    clNote: sumCl === 0 ? '全场留资 0 人' : `${(firstCl && firstCl.t) || ''} 出现 ${firstCl.cl} 人`,
    cmMaxY: Math.max(1, ...curve.map(p => p.cm || 0)),
    wmMaxY: Math.max(1, ...curve.map(p => p.wm || 0)),
    clMaxY: Math.max(1, ...curve.map(p => p.cl || 0)),
    maxOnlineY: Math.max(onStep * 2, Math.ceil(maxOnCurve / onStep) * onStep),
    onlineYStep: onStep,
    readNote: content.curveReadNote ? fmtVisible(maskText(content.curveReadNote)) : '曲线仅呈现时间上是否前后相继，单个指标波动不能直接证明某句话术有效或无效，需同时考虑投流进人节奏。'
  };

  // 曲线事件：定位到对应北京 HH:MM 的曲线点与逐字段落
  const curveEvents = (Array.isArray(content.curveEvents) ? content.curveEvents : []).map(ev => {
    const label = fmtVisible(maskText(requireStr(ev.label, 'curveEvents.label')));
    let segNo = Number(ev.segNo);
    if (!Number.isInteger(segNo) || !rawSegs.some(s => s.no === segNo)) {
      // 按北京 HH:MM 在曲线里找到第一个匹配点的 relSec，再映射到段
      const pt = curve.find(p => p.t === ev.t) || curve.find(p => ev.t >= p.t);
      segNo = pt ? segNoForRelSec(pt.ts - replayStartTs) : rawSegs[0].no;
    }
    return { t: String(ev.t || ''), label, segNo, kind: ev.kind === 'good' ? 'good' : (ev.kind === 'lead' ? 'lead' : 'bad') };
  });

  // ---------- 话术对照表时间线 ----------
  const moduleNameMap = {};
  for (const m of TYPE_LIB.modules) moduleNameMap[m.key] = m.name;
  const timeline = (Array.isArray(content.timeline) ? content.timeline : []).map((r, i) => {
    const ex = extractRange(r, `timeline[${i}]`);
    const pool = r.kind === 'g' ? goods : problems;
    const card = pool.find(x => x.typeCode === r.typeCode) || (pool.length ? pool[0] : null);
    const tag = r.tag || (r.kind === 'g' ? '优秀' : '问题');
    const modLabel = Array.isArray(r.moduleLabels) && r.moduleLabels.length ? r.moduleLabels.join(' / ')
      : (card ? card.modules.slice(0, 2).map(k => moduleNameMap[k]).join(' / ') : '综合');
    const delta = r.delta ? fmtVisible(maskText(r.delta)) : (card ? (card.dimName.replace('话术', '') + ' ' + (tag === '优秀' ? '+' + (card.dimScoreDelta || 1) : '−' + Math.abs(card.dimScoreDelta || 5))) : '—');
    const relSecFromR = r.bjTime ? null : null;
    const approxSec = toSecFromMmss(ex.resolved.approxRel);
    return {
      time: `${ex.resolved.bj}（开播后 ${approxSec >= 0 ? ex.resolved.approxRel : ex.resolved.approxRel}）`,
      module: modLabel,
      tag: ['问题', '优秀', '中性'].includes(tag) ? tag : '中性',
      quote: ex.resolved.text,
      delta: tag === '优秀' ? delta.replace('−', '+') : delta,
      note: fmtVisible(maskText(requireStr(r.note, `timeline[${i}].note`))),
      cardKind: card ? (goods.includes(card) ? 'g' : 'p') : '',
      cardId: card ? card.id : ''
    };
  });
  function toSecFromMmss(s) { const p = String(s).split(':').map(Number); return (p[0] || 0) * 60 + (p[1] || 0); }

  // ---------- 评论内容分析（主题、用户集中度、统计卡） ----------
  const audByIdx = new Map(cm.audience.map(a => [a.idx, a]));
  const assignedIdx = new Set();
  const commentTopics = (Array.isArray(content.commentTopics) ? content.commentTopics : []).map((t, i) => {
    const idxs = Array.isArray(t.idxs) ? t.idxs.map(Number) : [];
    for (const id of idxs) {
      assert(audByIdx.has(id), `commentTopics[${i}] 引用了不存在的观众评论序号 #${id}（范围 1–${cm.audience.length}，见 comments_index.txt）`);
      assert(!assignedIdx.has(id), `观众评论 #${id} 被重复分配到多个评论主题（主题必须互斥）`);
      assignedIdx.add(id);
    }
    const rows = idxs.map(id => audByIdx.get(id));
    const labelSet = [...new Set(rows.map(r => r.label))];
    const who = labelSet.length === 0 ? '0 人' : (labelSet.length === 1 ? `${labelSet[0]}（1 人）` : `${labelSet[0]}、${labelSet.slice(1).map(l => l.replace('观众 ', '')).join('、')}（${labelSet.length} 人）`);
    return {
      topic: requireStr(t.topic, `commentTopics[${i}].topic`),
      count: rows.length,
      users: labelSet.length,
      who,
      replyStatus: fmtVisible(maskText(requireStr(t.replyStatus, `commentTopics[${i}].replyStatus`))),
      tag: t.tag || '未收口'
    };
  }).filter(t => t.count > 0);
  const unassigned = cm.audience.filter(a => !assignedIdx.has(a.idx));
  if (unassigned.length) {
    commentTopics.push({
      topic: '其他零散评论',
      count: unassigned.length,
      users: new Set(unassigned.map(u => u.label)).size,
      who: '多位零散发言观众',
      replyStatus: '未单独归入上述主题的日常或零散留言，详见下方观众评论明细与逐字稿定位。',
      tag: '零散带过'
    });
  }

  // 用户集中度：主个体行 + 尾部合并行，高度稳定
  const userMap = new Map();
  for (const a of cm.audience) {
    const key = a.label;
    if (!userMap.has(key)) userMap.set(key, { label: a.label, count: 0, firstIdx: a.idx, texts: [] });
    const u = userMap.get(key);
    u.count++; u.texts.push(a.text);
  }
  const sortedUsers = [...userMap.values()].sort((a, b) => b.count - a.count || a.firstIdx - b.firstIdx);
  const userFocus = content.userFocus || {};
  let userRank = [];
  const maxCnt = sortedUsers.length ? sortedUsers[0].count : 1;
  const top2Sum = (sortedUsers[0] ? sortedUsers[0].count : 0) + (sortedUsers[1] ? sortedUsers[1].count : 0);
  const top2PctVal = cm.audience.length ? top2Sum / cm.audience.length * 100 : 0;
  const hotThreshold = top2PctVal >= 50 && sortedUsers.length >= 2 ? 2 : 0;
  const ge2Count = sortedUsers.filter(u => u.count >= 2).length;
  const mainIndividualCount = Math.min(sortedUsers.length, 6, Math.max(Math.min(sortedUsers.length, 4), ge2Count));
  const mainUsers = sortedUsers.slice(0, mainIndividualCount);
  const restUsers = sortedUsers.slice(mainIndividualCount);
  const rankItems = mainUsers.slice();
  if (restUsers.length) {
    rankItems.push({ isGroup: true, list: restUsers, label: restUsers.map(u => u.label).join(' / '), count: restUsers.reduce((a, u) => a + u.count, 0) });
  }
  userRank = rankItems.map(it => {
    if (it.isGroup) {
      const defFocus = `人均 ${(it.count / it.list.length).toFixed(1)} 条：如「${it.list[0].texts[0].slice(0, 18)}」等零散提问`;
      return { nick: it.label, count: it.count, pct: cm.audience.length ? Number((it.count / cm.audience.length * 100).toFixed(1)) : 0, focus: userFocus[it.label] ? maskText(userFocus[it.label]) : maskText(defFocus), barPct: Math.min(100, Math.round(it.count / maxCnt * 100)), hot: false };
    }
    const topHotIdx = sortedUsers.indexOf(it);
    const f = userFocus[it.label] ? maskText(userFocus[it.label]) : `主要发言：「${maskText(it.texts[0]).slice(0, 32)}」`;
    return { nick: it.label, count: it.count, pct: cm.audience.length ? Number((it.count / cm.audience.length * 100).toFixed(1)) : 0, focus: fmtVisible(f), barPct: Math.min(100, Math.round(it.count / maxCnt * 100)), hot: topHotIdx >= 0 && topHotIdx < hotThreshold };
  });

  const audUsersCount = cm.commentSummary.audienceUsers;
  const letters = [...new Set(cm.audience.map(a => a.label.replace('观众 ', '')))];
  const rangeLabel = letters.length === 0 ? '无' : (letters.length === 1 ? '观众 ' + letters[0] : '观众 ' + letters[0] + '–' + letters[letters.length - 1]);
  let stat2;
  if (sortedUsers.length >= 2) {
    const u1 = sortedUsers[0], u2 = sortedUsers[1];
    stat2 = { v: c.pct1(top2PctVal), n: `前两名${u1.label}（${u1.count} 条）+ ${u2.label.replace('观众 ', '')}（${u2.count} 条）合计 ${u1.count + u2.count} 条的占比`, bad: top2PctVal >= 50 };
  } else {
    stat2 = { v: cm.audience.length ? '100.0%' : '0.0%', n: '发言观众不足 2 人，无集中度对照', bad: false };
  }
  const cmtStats = [
    { v: `${cm.audience.length} 条 / ${audUsersCount} 人`, n: `观众发言条数与去重人数（大屏评论次数为 ${c.fmtInt(commentCount)} 次）`, bad: false },
    stat2,
    cm.merchants.length === 0
      ? { v: '0 条', n: '官方账号本场未产生书面评论回复记录', bad: false }
      : (cm.commentSummary.uniqueBodyCount === 1
        ? { v: `${cm.merchants.length} 条同一句`, n: '官方账号书面回复去掉 @昵称 后正文完全一致', bad: cm.merchants.length >= 5 }
        : { v: `${cm.merchants.length} 条 / ${cm.commentSummary.uniqueBodyCount} 种`, n: '官方书面回复去掉 @昵称 后的正文种类', bad: false }),
    { v: `${imOpen} / ${imSessions} 人`, n: `私信会话里用户真正开口的比例，其余 ${Math.max(0, imSessions - imOpen)} 个未发消息`, bad: imSessions > 0 && imOpen / imSessions < 0.3 }
  ];
  const cmtMeta = { rangeLabel, audienceUsers: audUsersCount };

  // 页面评论列表：只放观众评论（官方回复不进入列表），字段最小化无 PII
  const commentsView = cm.audience.map(a => ({ bj: a.bj, isMerchant: false, nick: a.label, text: maskText(a.text), rel: a.rel, relSec: a.relSec }));

  // ---------- 结果摘要、复盘摘要、模块、速查三句、合规、学习计划、数据复盘结论 ----------
  const resultSummary = (Array.isArray(content.resultSummary) ? content.resultSummary : []).slice(0, 3).map(x => fmtVisible(maskText(String(x))));
  assert(resultSummary.length === 3, 'resultSummary 必须正好提供 3 条结果摘要结论');
  const resultHint = content.resultHint ? fmtVisible(maskText(content.resultHint))
    : (wdPass && enterPass
      ? `人均观看时长与曝光进入率高于参考线，说明“进房和短时停留”不是最短板；真正需要优先核对的是${!wmPass && !leadPass ? '小风车点击与最终留资' : (!wmPass ? '小风车点击' : (!leadPass ? '最终留资' : '线索后续有效性'))}。`
      : `本场${!wdPass ? '人均观看时长' : ''}${!wdPass && !enterPass ? '与' : ''}${!enterPass ? '曝光进入率' : ''}低于参考线，建议先核对投流人群精准度与进房后的前 30 秒留人内容。`);

  const typeCodeToP = new Map(problems.map(p => [p.typeCode, p]));
  const typeCodeToG = new Map(goods.map(g => [g.typeCode, g]));
  const summariesIn = Array.isArray(content.summaries) ? content.summaries : [];
  assert(summariesIn.length === 3, 'summaries 复盘摘要必须正好 3 条');
  const summaries = summariesIn.map((s, i) => ({
    no: String(i + 1).padStart(2, '0'),
    title: fmtVisible(maskText(requireStr(s.title, `summaries[${i}].title`))),
    evidence: fmtVisible(maskText(requireStr(s.evidence, `summaries[${i}].evidence`))),
    action: fmtVisible(maskText(requireStr(s.action, `summaries[${i}].action`))),
    links: (Array.isArray(s.links) ? s.links : []).map(l => {
      const card = l.kind === 'g' ? typeCodeToG.get(l.typeCode) : typeCodeToP.get(l.typeCode);
      if (!card) return null;
      return { kind: l.kind === 'g' ? 'g' : 'p', id: card.id, label: maskText(l.label || '查看对应话术卡') };
    }).filter(Boolean)
  }));

  const modulesInput = content.modules || {};
  const modules = TYPE_LIB.modules.map(m => {
    const mi = modulesInput[m.key] || {};
    return {
      key: m.key, name: m.name,
      brief: fmtVisible(maskText(mi.brief || '—')),
      tip: fmtVisible(maskText(mi.tip || '—'))
    };
  });

  const quickSwaps = (Array.isArray(content.quickSwaps) ? content.quickSwaps : []).slice(0, 3).map((q, i) => {
    const card = typeCodeToP.get(q.typeCode);
    return { cid: card ? card.id : (problems[0] ? problems[0].id : ''), scene: fmtVisible(maskText(requireStr(q.scene, `quickSwaps[${i}].scene`))), old: fmtVisible(maskText(q.old || '')), nw: fmtVisible(maskText(q.nw || '')) };
  }).filter(q => q.cid && q.old && q.nw);

  const compliance = (Array.isArray(content.compliance) ? content.compliance : []).map((x, i) => ({
    level: maskText(requireStr(x.level, `compliance[${i}].level`)),
    text: fmtVisible(maskText(requireStr(x.text, `compliance[${i}].text`)))
  }));
  const complianceSummaryText = content.complianceSummaryText ? maskText(content.complianceSummaryText)
    : `概述：共 ${compliance.length} 类提醒（${compliance.slice(0, 4).map(x => x.level.replace(' [待核验]', '').slice(0, 10)).join('、')}）· 未确认项标 [待核验] 不扣分 · 仅作通用提醒，非法律结论`;

  const learning = (Array.isArray(content.learning) ? content.learning : []).slice(0, 3).map((l, i) => ({
    title: fmtVisible(maskText(requireStr(l.title, `learning[${i}].title`))),
    how: fmtVisible(maskText(requireStr(l.how, `learning[${i}].how`))),
    check: fmtVisible(maskText(requireStr(l.check, `learning[${i}].check`)))
  }));
  assert(learning.length > 0, 'learning 学习计划至少提供 1 条（建议 3 条）');

  const dataReview = (Array.isArray(content.dataReview) ? content.dataReview : []).map((d, i) => ({
    title: fmtVisible(maskText(requireStr(d.title, `dataReview[${i}].title`))),
    facts: fmtVisible(maskText(requireStr(d.facts, `dataReview[${i}].facts`))),
    analysis: fmtVisible(maskText(requireStr(d.analysis, `dataReview[${i}].analysis`))),
    next: fmtVisible(maskText(requireStr(d.next, `dataReview[${i}].next`)))
  }));
  assert(dataReview.length >= 3, 'dataReview 数据复盘结论至少 3 条（建议 5 条）');

  const segDurs = rawSegs.map(s => lineObjs[s.endLine - 1].e - lineObjs[s.startLine - 1].s);
  const minD = segDurs.length ? Math.min(...segDurs) : 0, maxD = segDurs.length ? Math.max(...segDurs) : 0;
  const segMeta = { durDesc: maxD >= 60 ? `单段约 ${Math.round(minD)} 秒至 ${(maxD / 60).toFixed(1)} 分钟` : `单段约 ${Math.round(minD)}–${Math.round(maxD)} 秒` };
  const segIntroClean = segMeta.durDesc; // 仅供内部参考

  // ---------- 证据质量（自动统计真实条数与交叉核验） ----------
  const trendMetricCount = Object.keys(ep.configMapOf(detail.trendCfg)).length;
  const durMinutes = (endTs - startTs) / 60;
  const eqExtra = content.evidenceNotes || {};
  const crossParts = [];
  crossParts.push(`后台大屏「评论人数」${c.fmtInt(commentUv)} 人，评论明细中去重发言观众 ${cm.commentSummary.audienceUsers} 人（${commentUv === cm.commentSummary.audienceUsers ? '两者一致' : '存在差异，可能来自统计时点或去重规则不同，如实并列展示'}）`);
  if (cm.merchants.length) crossParts.push(`官方账号发出 ${cm.merchants.length} 条回复，去掉开头 @昵称 后不同正文 ${cm.commentSummary.uniqueBodyCount} 种`);
  crossParts.push(`分钟曲线评论量合计 ${c.fmtInt(sumCm)} 次与大屏「评论次数」${c.fmtInt(commentCount)} 次${sumCm === commentCount ? '一致' : '略有差异（统计窗口或时点差异）'}`);
  const evidenceQuality = {
    used: [
      `本场回放本地离线转写 ${lineObjs.length} 行（直播时长约 ${Math.round(durMinutes)} 分钟，本地 SenseVoice 模型处理，音频未外发；时间轴起点按回放流起点对齐并与评论时间交叉参照）。`,
      `直播大屏概览 ${Object.keys(ov).length} 项已映射指标（含官方指标口径说明）、分钟趋势曲线 ${curve.length} 个时间点（趋势列编号已用趋势配置接口的字段名核对，本报告曲线只取在线人数、评论量、小风车点击次数、全场景线索人数 4 项）、流量来源构成、私信会话统计（${imSessions} 个会话仅统计消息数状态，未读取聊天正文）。`,
      `评论流记录共 ${cm.all.length} 条（观众发言 ${cm.audience.length} 条、门店官方回复 ${cm.merchants.length} 条）、线索明细 ${cluesRaw.length} 条（仅统计来源路径与时间，客户姓名与电话一律不写入报告）。`
    ],
    gaps: [
      '未提供品牌官方配置表、当期价格权益政策与门店实时库存表的逐条核验材料：口播中涉及配置参数、续航、补贴、指导价、库存真假的内容一律标 [待核验] 且不据此扣分；只对口播自相矛盾、频繁改口、指令混乱等可直接核实的语言事实计分。',
      ...(Array.isArray(eqExtra.gapsExtra) ? eqExtra.gapsExtra : []).map(x => maskText(String(x)))
    ],
    assumptions: [
      `转写行时间按每行起止秒线性插值估算单句位置，起点对齐回放流时间戳为北京时间 ${c.tsToHMS(replayStartTs)}（后台场次信息记录开播 ${c.tsToHMS(startTs)}，相差 ${Math.abs(replayStartTs - startTs)} 秒）；卡片展示区间与近似开播后时间，不写无依据的毫秒级精确时间。`,
      '评分对象统一写“当班主播 / 直播小组”，不按个人拆分评分，同一场只评一套分。',
      ...(Array.isArray(eqExtra.assumptionsExtra) ? eqExtra.assumptionsExtra : []).map(x => fmtVisible(maskText(String(x))))
    ],
    crossCheck: crossParts.join('；') + '。'
  };

  const tips = Object.assign({
    score: '各维度分 = 100 − 问题类型扣分（普通问题每类 −5、经确认的违规类型每类 −3）+ 优秀类型加分（每类 +1），限制在 0 到 100 分并取整。同一类型整场只计一次，同类复现只列证据不重复计分。综合分 = 100 −（累计扣分 − 优秀加分），不使用权重。',
    composite: `综合分 = 100 − 累计净扣分。全场累计扣分 ${totalDeduct} 分、优秀加分 ${bonusSum} 分，净扣 ${netDeduct} 分。全篇不使用权重，也不设等级标签。`,
    noGrade: '评分不设等级、星级、奖牌或“合格/不合格”标签。分数只反映本模型规则下的口播与书面应答加减分，不等于实际留资或成交效果。',
    evidenceScore: '某维度缺少必要证据时标“暂不出分”，综合分也随之写“暂不出分”，不用 100 或 0 补位。',
    dataStandard: '各比率下方的“标准”为门店运营参考线：人均观看时长 ≥30 秒、曝光进入率 ≥3.0%、互动率 ≥3.0%、小风车点击率 ≥4.0%、留资率（线索÷场观）≥1.5%。不代表平台官方考核线。页面展示金额取整、百分比保留 1 位小数，悬停 ? 批注保留原始精确值供对账。',
    windmillVsCard: '小风车点击率只看小风车组件的点击次数与展示次数之比（不含讲解卡，且是次数不是人数）；卡片点击与“小风车&卡片合并点击人数”在下方大屏面板单独列出，口径不同不要混算。',
    seconds60: '旁证观察纪律：单个分钟指标波动不能证明因果。至少两个方向一致的独立信号且排除投流进人等替代解释，才写“可能相关”；否则只写“时间上前后相继 / 并存，原因待验证”。数据旁证只展示，不参与加减分。',
    retention: '大于 1 分钟观看人次按“人次”统计（非去重人数），与累计观看人数相除只作粗略深度观看参考。',
    asr: '转写来自本地 SenseVoice 语音识别，可能存在同音错字。逐字原话保留原文不改写；识别疑点或无法核验的说法标 [待核验]，不因识别错字扣分。'
  }, content.tips || {});

  const meta = {
    title: (content.meta && content.meta.title) || `${accountName} · 抖音直播话术复盘报告`,
    store: accountName,
    date: c.tsToYMD(startTs),
    timeRange: `${c.tsToHM(startTs)}–${c.tsToHM(endTs)}`,
    durationText: c.hms(endTs - startTs),
    roomTitle: maskText(roomTitle),
    roleLabel: (content.meta && content.meta.roleLabel) || '当班主播 / 直播小组',
    generatedAt: c.tsToYMD(Math.floor(Date.now() / 1000)),
    scopeNote: (content.meta && content.meta.scopeNote) || '单场复盘 · 仅评口播与书面应答行为，不设等级 · 观众昵称与同事姓名已脱敏'
  };

  const outData = {
    meta,
    summaries, scores, modules, problems, goods,
    commentSummary: cm.commentSummary, commentsView,
    segments: rawSegs, segMeta,
    timeline, learning, compliance, complianceSummaryText,
    evidenceQuality, eqSummaryText: `本地离线转写 ${lineObjs.length} 行 + 后台只读数据 ｜ 观众昵称与手机号已脱敏，配置与价格未核实项标 [待核验]（点击展开）`,
    tips, kpiRow1, kpiRow2, resultSummary, resultHint,
    screenGroups, traffic, funnelMain, funnelTip, funnelBottomNote,
    profileFunnels, curve, curveMeta, curveEvents,
    cmtMeta, cmtStats, commentTopics, userRank,
    quickSwaps, dataReview,
    copyLeadNote: leadPathSingle ? `（${leadPathSingle}来源）` : ''
  };

  // 最终兜底：对整棵 JSON 树的字符串再做一次手机号脱敏，且不允许包含 verifiedRaw 等未脱敏原话字段
  const clean = scrubFinal(outData);
  const dataPath = args.data || path.join(caseDir, 'review_data.json');
  c.writeJSON(dataPath, clean);
  console.log(JSON.stringify({
    ok: true, dataPath,
    scores: { total: clean.scores.total, dims: clean.scores.dims.map(d => `${d.key}:${d.score}`).join(' ') },
    kpi: clean.kpiRow1.map(k => k.name + '=' + k.value).join(' | '),
    row2: clean.kpiRow2.map(k => k.name + '=' + k.value + '(' + k.std + ')').join(' | '),
    segments: clean.segments.length, problems: clean.problems.length, goods: clean.goods.length,
    audienceComments: clean.commentsView.length, commentTopicSum: clean.commentTopics.reduce((a, t) => a + t.count, 0)
  }, null, 2));
}

function scrubFinal(obj) {
  if (typeof obj === 'string') return c.maskPhoneInText(obj);
  if (Array.isArray(obj)) return obj.map(scrubFinal);
  if (obj && typeof obj === 'object') {
    const out = {};
    for (const k of Object.keys(obj)) {
      if (k === 'verifiedRaw' || k === 'rawNick' || k === 'openId' || k === 'roomId' || k === 'open_id' || k === 'room_id') continue;
      out[k] = scrubFinal(obj[k]);
    }
    return out;
  }
  return obj;
}

try { main(); } catch (e) { console.error('prepare_data 失败：' + e.message); process.exit(1); }
