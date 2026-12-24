#!/usr/bin/env node
'use strict';
/**
 * 自动发现当前登录态可见的抖音账号与直播场次（无需门店映射表，不限品牌）
 * 用法：
 *   node scripts/list_sessions.js [--date=YYYY-MM-DD | --days=7 | --from=YYYY-MM-DD --to=YYYY-MM-DD]
 *                                 [--account=关键词] [--port=9334] [--profile=<dir>] [--workspace=<dir>] [--out=<file>]
 */
const path = require('path');
const c = require('./lib/common');
const args = c.parseArgs(process.argv.slice(2));
const ws = path.resolve(args.workspace || process.cwd());

(async () => {
  const conn = await c.connectBackend(args);
  if (!conn.loggedIn) {
    console.log(JSON.stringify({ ok: false, needLogin: true, port: conn.port, hint: '懂车云店未登录，自动化窗口已置顶，请用户本人扫码登录后再执行。' }, null, 2));
    await c.finishBackend(conn, 2);
  }

  const nowSec = Math.floor(Date.now() / 1000);
  let minTs, maxTs;
  if (args.from) {
    minTs = c.parseBjDateTime(args.from + ' 00:00:00');
    maxTs = args.to ? Math.min(nowSec, c.parseBjDateTime(args.to + ' 23:59:59')) : nowSec;
  } else if (args.date) {
    minTs = c.parseBjDateTime(args.date + ' 00:00:00');
    maxTs = Math.min(nowSec, c.parseBjDateTime(args.date + ' 23:59:59'));
  } else {
    const days = Number(args.days || 7);
    minTs = nowSec - days * 86400;
    maxTs = nowSec;
  }
  if (!minTs || maxTs <= minTs) { console.error('时间范围无效或超出允许范围'); process.exit(1); }

  const res = await conn.page.evaluate(async ({ minTs, maxTs, accountKw }) => {
    const post = async (u, body) => {
      const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify(body) });
      return await r.json();
    };
    const get = async (u) => {
      const r = await fetch(u, { credentials: 'include' });
      return await r.json();
    };
    // 1. 动态获取当前登录可访问的账号（同一接口带不同查询参数可能返回不同范围，合并去重）
    const memberUrls = [
      '/motor/dealer/jdc_saas/matrix_rank/account/member/list',
      '/motor/dealer/jdc_saas/matrix_rank/account/member/list?has_live_scope=1'
    ];
    const memberMap = new Map();
    for (const mu of memberUrls) {
      try {
        const mj = await get(mu);
        for (const m of ((mj.data && mj.data.members) || [])) {
          const oid = m.user_info && m.user_info.open_id;
          if (oid) memberMap.set(oid, {
            openId: oid,
            name: m.name || m.user_info.nickname || '',
            dyId: m.user_info.aweme_id || '',
            shopName: m.shop_name || m.tenant_name || '',
            tenantName: m.tenant_name || '',
            cityName: m.city_name || '',
            hasLiveScope: m.has_live_scope !== false
          });
        }
      } catch (e) {}
    }
    let accounts = [...memberMap.values()];
    if (accountKw) {
      const kw = accountKw.toLowerCase();
      accounts = accounts.filter(a => [a.name, a.shopName, a.tenantName, a.dyId, a.cityName].some(v => String(v).toLowerCase().includes(kw)));
    }

    // 2. 按 <=6.5 天窗口切片拉场次排行（接口限制时间范围且 max 不能晚于当前时间）
    const windows = [];
    const step = 6 * 86400 + 3600;
    for (let s = minTs; s < maxTs; s += step) windows.push({ min: s, max: Math.min(maxTs, s + step - 1) });
    const openIds = accounts.length ? accounts.map(a => a.openId) : [null]; // 空列表时尝试不带 open_ids 拉当前默认账号
    const batches = [];
    if (accounts.length) { for (let i = 0; i < openIds.length; i += 20) batches.push(openIds.slice(i, i + 20)); }
    else batches.push(null);

    const roomMap = new Map();
    const errors = [];
    for (const b of batches) {
      for (const w of windows) {
        let pageNum = 1;
        while (pageNum <= 10) {
          const body = { fw_account_ids: [], filter_time_range: { min: w.min, max: w.max }, page: pageNum, page_size: 100, account_type: 3 };
          if (b && b.length) body.open_ids = b;
          const j = await post('/motor/dealer/jdc_saas/data/module_indicator/live_room_rank', body);
          if (j.status !== 0 || !j.data) { errors.push({ batch: b, window: w, status: j.status, message: j.message }); break; }
          const items = j.data.items || [];
          for (const it of items) {
            const o = {};
            for (const col of (it.column_value_list || [])) o[col.field] = col.value !== undefined ? col.value : col.value_list;
            const rid = String(o.room_id || '');
            if (rid) roomMap.set(rid, Object.assign({ _openIdFromCol: o.open_id }, o));
          }
          const total = Number(j.data.total || items.length);
          if (!items.length || pageNum * 100 >= total) break;
          pageNum++;
        }
      }
    }
    return { accounts, rawRooms: [...roomMap.values()], errors };
  }, { minTs, maxTs, accountKw: args.account || '' });

  const accByOpen = new Map(res.accounts.map(a => [a.openId, a]));
  const sessions = res.rawRooms.map(o => {
    const oid = String(o.open_id || o._openIdFromCol || '');
    const acc = accByOpen.get(oid) || {};
    return {
      roomId: String(o.room_id || ''),
      openId: oid,
      accountName: o.dy_nick_name || acc.name || '',
      shopName: acc.shopName || '',
      cityName: acc.cityName || '',
      title: o.live_room_title || '',
      startText: o.live_start_time || '',
      endText: o.live_end_time || '',
      startTs: c.parseBjDateTime(o.live_start_time),
      endTs: c.parseBjDateTime(o.live_end_time),
      durationText: o.live_duration || '',
      durationSec: c.toNum(o.live_duration_s),
      watchUv: c.toNum(o.live_watch_uv),
      clueCnt: c.toNum(o.live_ascribe_distinct_chance_cnt),
      cost: c.toNum(o.ad_cost),
      dyId: o.dy_id || acc.dyId || ''
    };
  }).filter(s => s.roomId).sort((a, b) => (b.startTs || 0) - (a.startTs || 0));

  const outPath = args.out || path.join(ws, '.tmp', 'dealer-live-review', 'sessions_' + minTs + '_' + maxTs + '.json');
  c.writeJSON(outPath, { ok: true, range: { min: c.tsToBJ(minTs), max: c.tsToBJ(maxTs) }, accountsFound: res.accounts, sessionCount: sessions.length, sessions, errors: res.errors, savedAt: c.tsToBJ(nowSec) });

  console.log('发现可见账号数：' + res.accounts.length + '，场次条数：' + sessions.length + '，已保存：' + outPath);
  if (res.accounts.length) console.log('可见账号样例：' + res.accounts.slice(0, 8).map(a => a.name + (a.shopName && a.shopName !== a.name ? '（' + a.shopName + '）' : '')).join('；'));
  sessions.slice(0, 40).forEach((s, i) => {
    console.log(`${String(i + 1).padStart(2, '0')}. ${s.accountName || '账号待核'} | ${s.startText} | ${s.durationText || '-'} | 场观 ${s.watchUv == null ? '-' : s.watchUv} | 线索 ${s.clueCnt == null ? '-' : s.clueCnt} | ${s.title} | room_id=${s.roomId}`);
  });
  if (res.errors.length) console.log('部分查询告警：' + JSON.stringify(res.errors.slice(0, 3)));
  await c.finishBackend(conn, 0);
})().catch(e => { console.error('list_sessions failed: ' + e.message); process.exit(1); });
