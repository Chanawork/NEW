#!/usr/bin/env node
'use strict';
/**
 * 抓取单场复盘所需的全部只读后台数据，并生成供模型阅读的脱敏摘要与评论索引
 * 用法：
 *   node scripts/pull_session.js --room-id=<room_id> [--port=9334] [--profile=<dir>] [--workspace=<dir>] [--dir=<caseDir>]
 *   node scripts/pull_session.js --date=YYYY-MM-DD --time=HH:MM [--account=关键词] [--dir=<caseDir>]
 */
const path = require('path');
const fs = require('fs');
const c = require('./lib/common');
const ep = require('./lib/evidence_prep');
const args = c.parseArgs(process.argv.slice(2));
const ws = path.resolve(args.workspace || process.cwd());

(async () => {
  const conn = await c.connectBackend(args);
  if (!conn.loggedIn) {
    console.log(JSON.stringify({ ok: false, needLogin: true, port: conn.port, hint: '请在自动化 Chrome 窗口内扫码登录懂车云店后重试。' }, null, 2));
    await c.finishBackend(conn, 2);
  }

  let rid = args['room-id'] ? String(args['room-id']).trim() : '';
  if (!rid && args.date) {
    // 复用场次查询定位 room_id
    const { spawnSync } = require('child_process');
    const tmpOut = path.join(ws, '.tmp', 'dealer-live-review', 'find_' + Date.now() + '.json');
    const r = spawnSync(process.execPath, [path.join(__dirname, 'list_sessions.js'), '--date=' + args.date, '--port=' + conn.port, '--profile=' + conn.profile, '--workspace=' + ws, '--out=' + tmpOut].concat(args.account ? ['--account=' + args.account] : []), { encoding: 'utf8' });
    if (!fs.existsSync(tmpOut)) {
      console.log(JSON.stringify({ ok: false, error: '场次定位失败：' + (r.stderr || r.stdout || '').slice(-500) }));
      await c.finishBackend(conn, 1);
    }
    const sj = c.readJSON(tmpOut);
    const matches = sj.sessions.filter(s => !args.time || s.startText.slice(11, 16) === args.time || (s.startTs && c.tsToHM(s.startTs) === args.time));
    if (matches.length !== 1) {
      console.log(JSON.stringify({ ok: false, error: '按条件匹配到 ' + matches.length + ' 场，请指定精确 --time=HH:MM 或直接用 --room-id', candidates: matches.slice(0, 10).map(m => ({ start: m.startText, title: m.title, account: m.accountName, roomId: m.roomId })) }));
      await c.finishBackend(conn, 1);
    }
    rid = matches[0].roomId;
  }
  if (!rid) { console.error('必须提供 --room-id 或 --date + --time（可加 --account 关键词）'); process.exit(1); }

  const fetched = await conn.page.evaluate(async ({ rid }) => {
    const j = async (p, opts) => {
      try {
        const r = await fetch(p, opts);
        const tx = await r.text();
        try { return JSON.parse(tx); } catch (e) { return { parse_error: true, sample: tx.slice(0, 200) }; }
      } catch (e) { return { error: String(e) }; }
    };
    const post = (name, body) => j('/motor/dealer/jdc_saas' + name, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify(body) });
    const get = (name) => j('/motor/dealer/jdc_saas' + name, { credentials: 'include' });
    const base = '/live/';
    const info = await get('/live/room/info?room_id=' + rid);
    const room = info && info.data && info.data.room;
    if (!room) return { roomInfoError: info };
    const start = Number(room.start_time) || 0;
    const end = Number(room.end_time) || (start + 3600);
    const dealerId = (room.owner_info && Number(room.owner_info.dealer_id)) || 0;
    const [overviewCfg, overview, trend, trendCfg, trafficDetail, trafficTrend, profile, imAnalysis, comments, clues, replay] = await Promise.all([
      post(base + 'screen/overview/config', {}),
      post(base + 'screen/overview/data', { room_id: rid, is_private: false }),
      post(base + 'screen/trend/data', { room_id: rid, is_private: false, time_dimension: 0 }),
      post(base + 'screen/trend/config', { room_id: rid }),
      post(base + 'screen/traffic_source_detail', { room_id: rid }),
      post(base + 'screen/traffic_source_trend', { room_id: rid, time_dimension: 'stat_time_minute' }),
      post(base + 'data/screen/watched_user_profile', { room_id: rid, filter_time_range: { min: start, max: end } }),
      post(base + 'data/screen/im_msg_analysis', { room_id: rid, query_type: 1, isLiving: false, page_size: 100000 }),
      get('/live/screen/comment/list_history_im?room_id=' + rid + '&page_num=1&page_size=10000'),
      post(base + 'data/screen/clue_analysis_list', { room_id: rid, filter_time_range: { min: start, max: end }, dealer_id: dealerId, page_size: 500, page_num: 1 }),
      get('/live/data/screen/get_replay_url?room_id=' + rid)
    ]);
    return { info, overviewCfg, overview, trend, trendCfg, trafficDetail, trafficTrend, profile, imAnalysis, comments, clues, replay };
  }, { rid });

  if (fetched.roomInfoError || !fetched.info || fetched.info.status !== 0) {
    console.log(JSON.stringify({ ok: false, error: 'room/info 获取失败', detail: fetched.roomInfoError || fetched.info }));
    await c.finishBackend(conn, 1);
  }

  const room = fetched.info.data.room;
  const owner = room.owner_info || {};
  const startTs = Number(room.start_time);
  const endTs = Number(room.end_time) || startTs;
  const m3u8 = (fetched.replay && fetched.replay.data && fetched.replay.data.replay_url) || '';
  const mTs = m3u8.match(/_(\d{10})_(\d{10})_record\.m3u8/) || m3u8.match(/_(\d{10})_/);
  const replayStartTs = mTs ? Number(mTs[1]) : startTs;

  const detail = Object.assign({}, fetched, { roomId: rid, replayStartTs, fetchedAt: c.nowBeijingStr ? c.nowBeijingStr() : c.tsToBJ(Math.floor(Date.now() / 1000)) });
  const caseDir = path.resolve(args.dir || path.join(ws, '.tmp', 'dealer-live-review', rid));
  c.ensureDir(caseDir);
  c.writeJSON(path.join(caseDir, 'detail.json'), detail);

  // 证据摘要（供模型阅读，绝不包含客户手机号/姓名/open_id）
  const { byKey } = ep.mapByKey(detail.overviewCfg, (detail.overview && detail.overview.data && detail.overview.data.data_map) || {});
  const cm = ep.prepareComments(detail, replayStartTs);
  const cv = ep.buildCurve(detail, replayStartTs);
  const imList = (detail.imAnalysis && detail.imAnalysis.data && detail.imAnalysis.data.im_msg_analysis_detail_list) || [];
  const imOpenList = imList.filter(x => Number(x.msg_cnt) > 0);
  const cluesRaw = (detail.clues && detail.clues.data && detail.clues.data.clue_list) || [];
  const cluePaths = {};
  cluesRaw.forEach(cl => { const k = cl.retention_path || '未知路径'; cluePaths[k] = (cluePaths[k] || 0) + 1; });
  // 线索标签（去掉手机号/姓名等敏感字段，只保留时间与路径文本供交叉分析）
  const clueBrief = cluesRaw.map(cl => {
    const s = JSON.stringify(cl).replace(/1[3-9]\d{9}/g, '手机号已隐去');
    const o = {}; try {
      const parsed = JSON.parse(s);
      for (const k of Object.keys(parsed)) {
        if (/phone|mobile|tel|name|avatar|sec_uid|open_id|wechat|customer_dy/i.test(k)) continue;
        if (typeof parsed[k] === 'string' || typeof parsed[k] === 'number') o[k] = parsed[k];
      }
    } catch (e) {}
    return o;
  });

  const summary = {
    roomId: rid,
    accountName: owner.account_name || owner.dy_nickname || '',
    roomTitle: room.title || '',
    startTime: c.tsToBJ(startTs),
    endTime: c.tsToBJ(endTs),
    durationText: c.hms(endTs - startTs),
    replayStartTime: c.tsToBJ(replayStartTs),
    replayStartTs,
    replayUrlAvailable: !!m3u8,
    overviewByKey: byKey,
    overviewMetricCount: Object.keys(byKey).length,
    trendPointsCount: cv.curve.length,
    curveSummary: {
      onlineMax: cv.curve.length ? Math.max(...cv.curve.map(p => p.on)) : 0,
      onlineAvg: cv.curve.length ? (cv.curve.reduce((a, b) => a + b.on, 0) / cv.curve.length) : 0,
      commentSum: cv.curve.reduce((a, b) => a + b.cm, 0),
      windmillSum: cv.curve.reduce((a, b) => a + b.wm, 0),
      windmillActiveMinutes: cv.curve.filter(p => p.wm > 0).map(p => ({ t: p.t, count: p.wm })),
      clueSum: cv.curve.reduce((a, b) => a + b.cl, 0),
      cluePoints: cv.curve.filter(p => p.cl > 0).map(p => ({ t: p.t, count: p.cl }))
    },
    imSummary: {
      sessionCount: imList.length,
      openCount: imOpenList.length,
      zeroMsgCount: imList.filter(x => Number(x.msg_cnt || 0) === 0).length,
      openTotalMsgs: imOpenList.reduce((a, x) => a + Number(x.msg_cnt || 0), 0)
    },
    clueSummary: { countFromDetailList: cluesRaw.length, paths: cluePaths, brief: clueBrief },
    commentSummary: cm.commentSummary,
    profileRaw: (detail.profile && detail.profile.data && detail.profile.data.kind_list) || [],
    trafficSourceTotal: (detail.trafficDetail && detail.trafficDetail.data && detail.trafficDetail.data.source_total) || []
  };
  c.writeJSON(path.join(caseDir, 'backend_summary.json'), summary);

  // 评论索引文件（仅给模型看的内部参考文件，观众编号供 commentTopics 的 idxs 引用）
  const lines = [
    `账号：${summary.accountName}｜场次标题：${summary.roomTitle}｜开播：${summary.startTime}｜转写时间起点：${summary.replayStartTime}`,
    `观众评论共 ${cm.audience.length} 条（去重观众 ${cm.commentSummary.audienceUsers} 人），官方回复 ${cm.merchants.length} 条（去掉开头 @昵称 后不同正文 ${cm.commentSummary.uniqueBodyCount} 种）。`,
    `下面 [#数字] 是给评论主题分组用的序号，请在 content.json 的 commentTopics[].idxs 里填写这些数字（每个序号整场最多归入一个主题）。`,
    ''
  ];
  cm.audience.forEach(a => {
    lines.push(`[#${a.idx}] ${a.label} | 北京 ${a.bj} | 开播后 ${a.rel}（relSec=${a.relSec}） | ${a.text}`);
  });
  lines.push('', '--- 官方书面回复样本与配对参考（不进页面评论列表，但用于核对回应质量） ---');
  cm.merchants.slice(0, 30).forEach(m => lines.push(`北京 ${m.bj} | 官方 | ${m.text}`));
  c.writeText(path.join(caseDir, 'comments_index.txt'), lines.join('\n'), 'utf8');

  console.log(JSON.stringify({
    ok: true,
    caseDir,
    roomId: rid,
    accountName: summary.accountName,
    startTime: summary.startTime,
    replayStartTime: summary.replayStartTime,
    replayUrlAvailable: summary.replayUrlAvailable,
    overviewMetrics: summary.overviewMetricCount,
    trendPoints: summary.trendPointsCount,
    audienceComments: cm.audience.length,
    merchantReplies: cm.merchants.length,
    nextSteps: [
      '转写回放：node <skill>/scripts/run_asr.js --dir="' + caseDir + '"',
      '转写完成后读取 transcript.txt、backend_summary.json、comments_index.txt，按 references/content-contract.md 写 content.json 到 ' + caseDir + ' 下'
    ]
  }, null, 2));
  await c.finishBackend(conn, 0);
})().catch(e => { console.error('pull_session failed: ' + e.message); process.exit(1); });
