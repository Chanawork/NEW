#!/usr/bin/env node
'use strict';
/**
 * 启动/复用自动化 Chrome 并检查懂车云店登录态（不读 Cookie、不限门店品牌）
 * 用法：node scripts/check_login.js [--port=9334] [--profile=<dir>] [--workspace=<dir>]
 */
const c = require('./lib/common');
const args = c.parseArgs(process.argv.slice(2));

(async () => {
  const conn = await c.connectBackend(args);
  if (conn.loggedIn) {
    const accounts = await conn.page.evaluate(async () => {
      const r = await fetch('/motor/dealer/jdc_saas/matrix_rank/account/member/list', { credentials: 'include' });
      const j = await r.json();
      const m = (j.data && j.data.members) || [];
      return m.map(x => ({ name: x.name || (x.user_info && x.user_info.nickname), shop: x.shop_name, city: x.city_name }));
    });
    const uniq = [...new Map(accounts.map(a => [a.name + '|' + a.shop, a])).values()];
    console.log(JSON.stringify({ ok: true, loggedIn: true, chromeState: conn.chromeState, port: conn.port, profile: conn.profile, visibleAccountsCount: uniq.length, visibleAccountsSample: uniq.slice(0, 10) }, null, 2));
    await c.finishBackend(conn, 0);
  } else {
    console.log(JSON.stringify({ ok: false, loggedIn: false, port: conn.port, profile: conn.profile, hint: '自动化 Chrome 窗口已打开并置顶，请在该窗口内用手机扫码自行登录懂车云店（不要输入或告诉 AI 密码/验证码）。登录完成后回复“已登录”再重跑本脚本。' }, null, 2));
    await c.finishBackend(conn, 2);
  }
})().catch(e => { console.error(JSON.stringify({ ok: false, error: e.message })); process.exit(1); });
