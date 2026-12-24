#!/usr/bin/env node
'use strict';
/**
 * 固定版式报告自动化验收（无头 Chrome，独立进程自开自关，不触碰用户登录态浏览器）。
 * 用法：
 *   node scripts/qa_report.js --html=<报告.html> [--dir=<caseDir>] [--shots=<截图目录>] [--forbid=<额外禁词，逗号分隔>]
 */
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const c = require('./lib/common');

(async () => {
  const args = c.parseArgs(process.argv.slice(2));
  const htmlPath = path.resolve(args.html || args._[0] || '');
  if (!htmlPath || !fs.existsSync(htmlPath)) { console.error('找不到报告 HTML：' + htmlPath); process.exit(2); }
  const caseDir = args.dir ? path.resolve(args.dir) : path.dirname(htmlPath);
  const shotsDir = args.shots ? path.resolve(args.shots) : '';
  if (shotsDir) c.ensureDir(shotsDir);

  // 文件级隐私扫描（HTML 全文含内嵌 JSON）
  const htmlRaw = fs.readFileSync(htmlPath, 'utf8');
  const fileFails = [];
  const forbidList = [];
  if (args.forbid) forbidList.push(...String(args.forbid).split(',').map(s => s.trim()).filter(s => s.length >= 2));
  // 若 caseDir 有 content.json，模型显式声明的口播念出昵称原词必须已全部替换
  const contentPath = path.join(caseDir, 'content.json');
  if (fs.existsSync(contentPath)) {
    try {
      const ct = JSON.parse(fs.readFileSync(contentPath, 'utf8'));
      for (const m of (ct.maskNames || [])) if (m && m.text && String(m.text).length >= 2) forbidList.push(String(m.text));
    } catch (e) {}
  }
  if (/1[3-9]\d{9}/.test(htmlRaw)) fileFails.push('HTML 文件中仍包含 11 位手机号');
  for (const f of [...new Set(forbidList)]) {
    if (htmlRaw.includes(f)) fileFails.push('HTML 文件中残留禁词/未脱敏昵称：' + f);
  }
  // 外部资源引用检查（允许无；file:// 页面绝不应拉外部脚本或样式）
  if (/<script[^>]+src=["']https?:\/\//i.test(htmlRaw) || /<link[^>]+href=["']https?:\/\//i.test(htmlRaw)) {
    fileFails.push('HTML 引用了外部脚本或样式资源');
  }

  const { chromium } = c.loadPlaywright();
  const exes = c.chromeCandidates();
  if (!exes.length) throw new Error('未找到 Chrome 或 Edge，无法执行 QA');
  const browser = await chromium.launch({ executablePath: exes[0], headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const fails = [...fileFails], passes = [];
  const errors = [], consoleErrors = [];
  const ok = (cond, msg) => { if (cond) { passes.push(msg); console.log('PASS:', msg); } else { fails.push(msg); console.log('FAIL:', msg); } };

  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('request', req => {
    const u = req.url();
    if (/^https?:\/\//i.test(u)) errors.push('外部网络请求：' + u);
  });

  await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'load' });
  await page.evaluate(() => { document.documentElement.style.scrollBehavior = 'auto'; });

  // 1. 一级模块顺序与基础结构
  const secs = await page.$$eval('section.sec', els => els.map(e => e.dataset.sec));
  ok(JSON.stringify(secs) === JSON.stringify(['overview', 'scores', 'summary', 'talk', 'learn', 'compliance']), '一级 6 模块顺序固定：' + secs.join(' > '));
  ok((await page.textContent('#sec-overview h2')) === '数据概览', '首模块标题为“数据概览”');
  ok(await page.$('#result-box') === null, '一级页面不内嵌结果摘要块（走右上角二级页）');
  ok(await page.$('.entry-banner') === null, '无废弃的大横幅入口');

  // 2. 可见文本代码标签与禁词（仅检查当前可见文本）
  const visMain = await page.evaluate(() => document.querySelector('.wrap').innerText);
  ok(!/\bP[012]\b/.test(visMain), '一级可见文本无 P0/P1/P2 代码标签');
  ok(!/\bW[1-9]\b|\bE[1-9]\b/.test(visMain), '一级可见文本无 W1 / E1 内部卡号');
  ok(!/open_id|room_id/i.test(visMain), '可见文本无 open_id / room_id 字段名');
  ok(!visMain.includes('核心转化数据') && !visMain.includes('过程关注指标'), '无“核心转化数据 / 过程关注指标”分组字眼');
  ok(!visMain.includes('整改行动'), '页面无“整改行动”模块');

  // 3. KPI 两行：各 5 卡、同宽、第二行更矮字更小、人均观看时长首位
  const r1 = await page.$$('#kpi-row-1 .kpi');
  const r2 = await page.$$('#kpi-row-2 .kpi');
  ok(r1.length === 5 && r2.length === 5, 'KPI 两行各 5 张卡');
  const boxes1 = await Promise.all(r1.map(x => x.boundingBox()));
  const boxes2 = await Promise.all(r2.map(x => x.boundingBox()));
  ok(boxes1.every(b => Math.abs(b.width - boxes1[0].width) < 1.5) && boxes2.every(b => Math.abs(b.width - boxes1[0].width) < 1.5), '两行 10 张卡片宽度完全一致');
  ok(boxes2[0].height < boxes1[0].height, `第二行卡片更矮 (${boxes2[0].height.toFixed(1)}px < ${boxes1[0].height.toFixed(1)}px)`);
  const f1 = await page.$eval('#kpi-row-1 .kpi-val', el => parseFloat(getComputedStyle(el).fontSize));
  const f2 = await page.$eval('#kpi-row-2 .kpi-val', el => parseFloat(getComputedStyle(el).fontSize));
  ok(f2 < f1, `第二行数字字号更小 (${f2}px < ${f1}px)`);
  const kpiNames1 = await page.$$eval('#kpi-row-1 .kpi-name', els => els.map(e => e.childNodes[0].textContent.trim()));
  const kpiNames2 = await page.$$eval('#kpi-row-2 .kpi-name', els => els.map(e => e.childNodes[0].textContent.trim()));
  ok(JSON.stringify(kpiNames1) === JSON.stringify(['场观', '投流消耗', '私信量', '线索量', 'CPL']), 'KPI 第一行顺序：' + kpiNames1.join('/'));
  ok(JSON.stringify(kpiNames2) === JSON.stringify(['人均观看时长', '曝光进入率', '互动率', '小风车点击率', '留资率']), 'KPI 第二行顺序（人均观看时长在最前）：' + kpiNames2.join('/'));
  const r2Vals = await page.$$eval('#kpi-row-2 .kpi-val', els => els.map(e => e.textContent.trim()));
  ok(r2Vals.slice(1).every(v => /^\d+\.\d%$/.test(v)), '第二行百分比指标均为 1 位小数：' + r2Vals.join('/'));
  const r2Text = await page.textContent('#kpi-row-2');
  ok(r2Text.includes('≥ 30 秒') && r2Text.includes('≥ 3.0%') && r2Text.includes('≥ 4.0%') && r2Text.includes('≥ 1.5%'), '第二行 5 条参考线文案完整');

  // 4. 四维评分：默认折叠类型标签与简评、可单开/全开/全关、无权重字样
  const detHidden0 = await page.$$eval('.dim-detail', els => els.length === 4 && els.every(e => e.offsetParent === null));
  ok(detHidden0, '四维卡片默认折叠类型标签与简评');
  const dimCards = await page.$$eval('#dim-grid .dim-card', els => els.map(e => { const r = e.getBoundingClientRect(); return { top: r.top, h: r.height }; }));
  ok(dimCards.length === 4 && dimCards.every(d => Math.abs(d.top - dimCards[0].top) < 2), '四维卡片一排 4 列展示');
  await page.click('#dim-btn-P');
  ok(await page.$eval('#dim-det-P', el => el.offsetParent !== null), '单卡“类型标签与简评”可展开');
  await page.click('#dim-all-btn');
  ok(await page.$$eval('.dim-detail', els => els.every(e => e.offsetParent !== null)), '一键展开全部四维简评生效');
  await page.click('#dim-all-btn');
  ok(await page.$$eval('.dim-detail', els => els.every(e => e.offsetParent === null)), '一键收起全部四维简评生效');

  // 5. 复盘摘要：3 条默认只露标题、改进方向、跳转按钮，证据折叠可展开
  const sumState = await page.evaluate(() => Array.from(document.querySelectorAll('.sum-fold-card')).map(d => ({
    title: d.querySelector('.sum-ttl').offsetParent !== null,
    act: d.querySelector('.sum-act').offsetParent !== null,
    evi: d.querySelector('[id^="sum-evi-"]').offsetParent !== null
  })));
  ok(sumState.length === 3 && sumState.every(s => s.title && s.act && !s.evi), '复盘摘要 3 条默认折叠（露标题与改进方向，藏证据）');
  await page.click('.sum-fold-card:first-child > button');
  ok(await page.$eval('#sum-evi-0', el => el.offsetParent !== null), '复盘摘要点击可展开证据');
  await page.click('.sum-fold-card:first-child > button');

  // 6. 合规默认折叠、概述可见
  ok(!(await page.$eval('#comp-details', el => el.open)), '通用合规风险提醒默认折叠');
  ok((await page.textContent('#comp-summary-note')).trim().length > 5, '合规折叠概述文案可见');
  ok(await page.$eval('#comp-grid', el => el.getBoundingClientRect().height === 0), '合规明细折叠时高度为 0');

  // 7. 红底按钮入口
  const redBtns = await page.$$eval('button', els => els.filter(e => e.textContent.trim() === '进入数据复盘与逐字稿分析 →').map(e => ({ bg: getComputedStyle(e).backgroundColor, vis: e.offsetParent !== null })));
  ok(redBtns.length >= 1 && redBtns.every(b => b.bg === 'rgb(180, 35, 24)'), '进入数据复盘按钮为固定红底 rgb(180, 35, 24)');

  // 8. 结果摘要二级页 + 证据质量折叠 + ESC
  await page.getByRole('button', { name: '查看结果摘要 →' }).click();
  await page.waitForSelector('#ov-result.open');
  const rsOk = await page.evaluate(() => ({
    conclusions: document.querySelectorAll('#result-page-list .dr-item').length === 3,
    eqClosed: !document.getElementById('eq-details').open,
    eqNote: document.getElementById('eq-summary-note').textContent.trim().length > 5
  }));
  ok(rsOk.conclusions && rsOk.eqClosed && rsOk.eqNote, '结果摘要二级页含 3 条结论，底部证据质量默认折叠且概述可见');
  await page.keyboard.press('Escape');
  ok(!(await page.$eval('#ov-result', el => el.classList.contains('open'))), 'ESC 关闭结果摘要二级页');

  // 9. 话术模块：7 业务 Tab、每页 ≤3 张、默认折叠、展开有 4 种口吻与推荐版、速查 Tab 3 句替换
  const tabs = await page.$$eval('.mod-tab', els => els.map(e => e.dataset.mod));
  ok(JSON.stringify(tabs) === JSON.stringify(['open', 'product', 'interact', 'objection', 'convert', 'rhythm', 'advice']), '业务 Tab 固定为 7 个：' + tabs.join('/'));
  let paginationOk = true, collapseOk = true;
  for (const key of tabs.slice(0, 6)) {
    await page.click(`.mod-tab[data-mod="${key}"]`);
    const info = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('#cards-holder .rcard'));
      return {
        n: cards.length,
        allCollapsed: cards.every(cd => cd.classList.contains('is-collapsed') && cd.querySelector('.compact-grid') && !cd.querySelector('.tone-grid'))
      };
    });
    if (info.n > 3) paginationOk = false;
    if (!info.allCollapsed) collapseOk = false;
  }
  ok(paginationOk, '6 个业务 Tab 每页最多展示 3 张卡');
  ok(collapseOk, '话术卡默认折叠态只显示核心原话/推荐话术/要点');
  // 展开第一张问题卡
  let foundProb = false;
  for (const key of tabs.slice(0, 6)) {
    await page.click(`.mod-tab[data-mod="${key}"]`);
    const btn = await page.$('#cards-holder .prob-card button:has-text("展开详情")');
    if (btn) {
      await btn.click();
      const toneCount = await page.$$eval(`#cards-holder .prob-card.is-expanded .tone-box`, els => els.length);
      const recBadges = await page.$$eval(`#cards-holder .prob-card.is-expanded .tone-box .badge`, els => els.filter(e => e.textContent.includes('推荐版')).length);
      ok(toneCount === 4 && recBadges === 1, '展开问题卡展示 4 种固定口吻且恰有 1 个推荐版');
      await page.click(`#cards-holder .prob-card button:has-text("收起")`);
      foundProb = true;
      break;
    }
  }
  ok(foundProb, '至少存在 1 张可展开的问题卡');
  await page.click('.mod-tab[data-mod="advice"]');
  ok(await page.$$eval('.quick-3 .q3-row', els => els.length === 3), '优化建议 Tab 提供 3 句旧话→新话速查');
  // 速查跳转到卡片不报错
  await page.click('.quick-3 .q3-row:first-child .btn-link');
  await page.waitForTimeout(120);
  ok(await page.$$eval('#cards-holder .rcard.is-expanded', els => els.length >= 1), '速查“看完整改写”可跳转到对应展开卡');

  // 10. 二级数据复盘页
  await page.click('#talk-sec button.btn-red');
  await page.waitForSelector('#ov.open');
  const ovOrder = await page.$$eval('#ov-content > .ov-sec', els => els.map(e => e.id));
  ok(JSON.stringify(ovOrder) === JSON.stringify(['d-screen', 'd-curve', 'd-cmt', 'd-tl', 'd-review']), '二级页 5 个区块顺序正确：' + ovOrder.join(' > '));
  ok(!(await page.textContent('#ov-content')).includes('小风车专项漏斗'), '无“小风车专项漏斗”');
  const pfInfo = await page.evaluate(() => Array.from(document.querySelectorAll('#d-screen .pf-grid > .flat-panel')).map(p => ({
    title: p.querySelector('span').textContent.trim(), top: p.getBoundingClientRect().top, text: p.innerText
  })));
  ok(pfInfo.length === 4 && Math.abs(pfInfo[1].top - pfInfo[0].top) < 2 && Math.abs(pfInfo[3].top - pfInfo[0].top) < 2, '4 个漏斗同一行并排（转化、年龄、性别、城市）');
  ok(pfInfo[0].title.startsWith('转化漏斗') && pfInfo[1].title.startsWith('年龄漏斗') && pfInfo[2].title.startsWith('性别漏斗') && pfInfo[3].title.startsWith('城市漏斗'), '最左为转化漏斗，后接年龄/性别/城市');
  ok(pfInfo.slice(1).every(p => (p.text.match(/\d+\.\d%/g) || []).length >= 1 && !/\d+\.\d{2,}%/.test(p.text)), '画像漏斗百分比均为 1 位小数');

  // 曲线：1 主图 + 3 小图、无外部依赖、事件签可点跳段
  ok((await page.$('#online-svg')) !== null && (await page.$$('#d-curve .mini-chart-box svg')).length === 3, '直播曲线 1 主图 + 3 同轴小图渲染正常');
  ok(!(await page.textContent('#d-curve')).includes('小分成'), '曲线说明无错别字“小分成”');
  const evCount = await page.$$eval('#online-svg .ev-flag', els => els.length);

  // 评论列表只放观众、每页 ≤4 且翻页同样 ≤4
  const cmtCheck = await page.evaluate(() => {
    const area = document.getElementById('cmt-table-area');
    const rows = Array.from(area.querySelectorAll('tbody tr'));
    return { n: rows.length, allAud: rows.every(tr => { const b = tr.querySelector('.badge'); return b && b.textContent.trim().startsWith('观众 '); }) };
  });
  ok(cmtCheck.n <= 4 && cmtCheck.allAud, '评论记录仅观众发言且每页最多 4 条');
  if (await page.$('#cmt-table-area .pager button:not([disabled]):not(.cur)')) {
    await page.evaluate(() => setCmtPage(2));
    const n2 = await page.$$eval('#cmt-table-area tbody tr', trs => trs.length);
    ok(n2 <= 4, '评论记录第 2 页也不超过 4 条');
  }

  // 话术对照表每页 ≤4 且行可跳卡片
  const tlN = await page.$$eval('#tl-table-area tbody tr', trs => trs.length);
  ok(tlN <= 4, '话术对照表每页最多 4 条');

  // 悬停 ? 出现，滚动收起
  await page.evaluate(() => document.getElementById('d-screen').scrollIntoView());
  await page.hover('#d-screen .tip-ico');
  await page.waitForTimeout(180);
  ok(await page.$eval('#tip-float', el => getComputedStyle(el).display !== 'none' && el.textContent.length > 4), '悬停 ? 批注正常弹出');
  await page.evaluate(() => window.dispatchEvent(new Event('scroll')));
  await page.waitForTimeout(120);
  ok(await page.$eval('#tip-float', el => getComputedStyle(el).display === 'none'), '滚动后 ? 批注自动收起');

  // 曲线事件签跳转
  if (evCount > 0) {
    await page.evaluate(() => document.querySelector('#online-svg .ev-flag').dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await page.waitForTimeout(150);
    const stAfterEv = await page.evaluate(() => ({ segCards: document.querySelectorAll('.seg-card').length, hl: !!document.querySelector('.seg-card.hl') }));
    ok(stAfterEv.segCards <= 4 && stAfterEv.hl, '点击曲线事件签跳转逐字稿对应段（每页 4 段且定位高亮）');
  }

  // 逐字稿分页 ≤4 段 + 搜索不丢焦点
  await page.click('#ov-btn-seg');
  const segN = await page.$$eval('.seg-card', els => els.length);
  ok(segN > 0 && segN <= 4, `逐字稿默认每页最多 4 段（当前 ${segN} 段）`);
  await page.click('#seg-search-input');
  await page.keyboard.type('车');
  const searchState = await page.evaluate(() => ({ focus: document.activeElement && document.activeElement.id, val: document.getElementById('seg-search-input').value, cards: document.querySelectorAll('.seg-card').length }));
  ok(searchState.focus === 'seg-search-input' && searchState.val === '车' && searchState.cards <= 4, '逐字稿搜索输入不丢焦点且结果每页 ≤4 段');
  await page.evaluate(() => { onSegQueryInput(''); });

  if (shotsDir) {
    await page.evaluate(() => setOvTab('data'));
    await page.evaluate(() => document.getElementById('d-screen').scrollIntoView());
    await page.screenshot({ path: path.join(shotsDir, 'ov_screen_funnels.png') });
    await page.evaluate(() => document.getElementById('d-curve').scrollIntoView());
    await page.screenshot({ path: path.join(shotsDir, 'ov_curve.png') });
    await page.evaluate(() => document.getElementById('d-cmt').scrollIntoView());
    await page.screenshot({ path: path.join(shotsDir, 'ov_comments.png') });
  }

  // ESC 关数据二级页
  await page.keyboard.press('Escape');
  ok(!(await page.$eval('#ov', el => el.classList.contains('open'))), 'ESC 关闭数据复盘二级页');

  // 可见精度复查：主页面正文不出现未取整常见金额与 2 位小数百分比（逐字原话与悬停 tip 除外）
  const wrapVisText = await page.evaluate(() => document.querySelector('.wrap').innerText);
  ok(!/\d+\.\d{2,}%/.test(wrapVisText), '一级可见文本无 2 位及以上小数百分比');

  if (shotsDir) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: path.join(shotsDir, 'top_overview_scores.png') });
    await page.evaluate(() => document.getElementById('talk-sec').scrollIntoView());
    await page.screenshot({ path: path.join(shotsDir, 'talk_module.png') });
  }

  // 移动端 390px 不横向溢出
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(150);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  ok(overflow <= 2, `390px 窄屏无横向溢出（超出 ${overflow}px）`);
  await browser.close();

  ok(errors.length === 0, '无 JS 异常或外部网络请求' + (errors.length ? '：' + errors.slice(0, 3).join('；') : ''));
  ok(consoleErrors.length === 0, '无 console.error' + (consoleErrors.length ? '：' + consoleErrors.slice(0, 3).join('；') : ''));

  console.log('\n=== QA SUMMARY ===');
  console.log(`通过 ${passes.length} 项，失败 ${fails.length} 项`);
  if (fails.length) console.log('FAILED:\n' + fails.map((x, i) => `${i + 1}. ${x}`).join('\n'));
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error('QA 运行异常：', e); process.exit(2); });
