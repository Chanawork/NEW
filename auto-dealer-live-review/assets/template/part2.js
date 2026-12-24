const DATA = __DATA__;
const TIPS = DATA.tips || {};
const esc = s => String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const tipIco = key => `<span class="tip-ico" data-tip="${esc(TIPS[key] || key)}">?</span>`;
function rich(t) {
  let s = esc(t);
  s = s.replace(/\[(待核验)\]/g, '<span class="badge badge-amber" style="font-size:10px;padding:0 4px;">$1</span>');
  s = s.replace(/【([^】]+)】/g, '<mark>$1</mark>');
  return s;
}

const P_NUM = {};
DATA.problems.forEach((p,i) => P_NUM[p.id] = '问题卡 ' + String(i+1).padStart(2,'0'));
const G_NUM = {};
DATA.goods.forEach((g,i) => G_NUM[g.id] = '优秀卡 ' + String(i+1).padStart(2,'0'));

const state = {
  mod: 'open', kind: 'all', page: 1,
  expanded: new Set(),
  ovOpen: false, ovTab: 'data',
  segScope: 'all', segQuery: '', segPage: 1, hlSeg: null,
  cmtFilter: 'all', cmtPage: 1,
  tlFilter: 'all', tlPage: 1
};

function renderHeader() {
  document.title = DATA.meta.title;
  document.getElementById('r-title').textContent = DATA.meta.title;
  document.getElementById('r-meta').innerHTML = [
    `门店账号：${esc(DATA.meta.store)}`,
    `直播时间：${esc(DATA.meta.date)} ${esc(DATA.meta.timeRange)}（${esc(DATA.meta.durationText)}）`,
    `直播标题：<span class="meta-pill">${esc(DATA.meta.roomTitle)}</span>`,
    `复盘对象：${esc(DATA.meta.roleLabel)}`,
    `生成日期：${esc(DATA.meta.generatedAt)}`
  ].join(' · ');
  document.getElementById('foot-note').textContent = DATA.meta.scopeNote + ' ｜ 数据来自懂车云店直播大屏与本场回放本地离线转写，未向外部发送报告。';
  document.getElementById('ov-sub-note').innerHTML = `统一取直播大屏口径 · 指标与参考标准说明 ${tipIco('dataStandard')} ${tipIco('windmillVsCard')}`;
}

function renderKpis() {
  document.getElementById('kpi-row-1').innerHTML = DATA.kpiRow1.map(k => `
    <div class="kpi ${k.danger ? 'danger' : ''}">
      <div class="kpi-top"><div class="kpi-name">${esc(k.name)} ${tipIcoHtml(k.tip)}</div></div>
      <div class="kpi-val ${k.danger ? 'kpi-bad' : ''}">${esc(k.value)}</div>
      <div class="kpi-sub">${esc(k.sub)}</div>
    </div>`).join('');
  document.getElementById('kpi-row-2').innerHTML = DATA.kpiRow2.map(k => `
    <div class="kpi ${k.pass ? '' : 'danger'}">
      <div class="kpi-top">
        <div class="kpi-name">${esc(k.name)} ${tipIcoHtml(k.tip)}</div>
        <span class="std-pill">标准 ${esc(k.std)}</span>
      </div>
      <div class="kpi-val-line">
        <span class="kpi-val ${k.pass ? 'kpi-good' : 'kpi-bad'}">${esc(k.value)}</span>
        <span class="kpi-diff-inline ${k.pass ? 'good' : 'bad'}" title="${k.pass ? '高于' : '低于'}参考线 ${esc(k.diff.replace(/^(高于|低于)参考线\s*/, ''))}">${k.pass ? '高 ' : '低 '}${esc(k.diff.replace(/^(高于|低于)参考线\s*/, ''))}</span>
      </div>
      <div class="kpi-sub">${esc(k.sub)}</div>
    </div>`).join('');
  document.getElementById('result-page-list').innerHTML = `
    <div class="ov-sec" style="border-left:4px solid var(--navy);">
      <div class="ov-sec-head"><div class="ov-sec-title">结果摘要（数据层面三条核心结论）</div><span class="sub-note">数字取整 · 百分比保留 1 位小数</span></div>
      ${DATA.resultSummary.map((x, i) => `<div class="dr-item" style="margin-bottom:8px;">
        <div class="dr-title">结论 ${i+1}</div>
        <div class="dr-line" style="font-size:13px;">${esc(x)}</div>
      </div>`).join('')}
      <div class="sub-note">${esc(DATA.resultHint)}</div>
    </div>`;
}
function openResultOverlay() {
  document.getElementById('ov-result').classList.add('open');
  document.getElementById('ov-result-body').scrollTop = 0;
  document.body.style.overflow = 'hidden';
}
function closeResultOverlay() {
  document.getElementById('ov-result').classList.remove('open');
  if (!state.ovOpen) document.body.style.overflow = '';
}
function tipIcoHtml(text) {
  return `<span class="tip-ico" data-tip="${esc(text)}">?</span>`;
}

function renderScores() {
  const sc = DATA.scores;
  document.getElementById('total-box').innerHTML = `
    <div style="display:flex;align-items:center;gap:10px;">
      <span class="dim-name" style="font-size:14px;">综合分 ${tipIco('composite')}</span>
      <span class="total-num" style="${sc.total === '暂不出分' ? 'font-size:23px;' : ''}">${sc.total}${sc.total === '暂不出分' ? '' : '<small>/ 100</small>'}</span>
    </div>
    <div class="total-formula" style="background:var(--bg);padding:5px 10px;border-radius:5px;font-weight:700;color:#1d3b5a;font-size:13px;">
      ${esc(sc.formulaText || ('100 −（' + sc.totalDeduct + ' − ' + sc.bonusSum + '）= ' + sc.total))}
    </div>
    <div class="total-formula" style="flex:1;min-width:280px;">${esc(sc.summaryLine1)}</div>
    <div class="total-formula" style="color:#667085;flex-basis:100%;">${esc(sc.scoreNote)}</div>`;
  document.getElementById('dim-grid').innerHTML = sc.dims.map(d => {
    const firstP = DATA.problems.find(p => p.dim === d.key);
    return `<div class="dim-card">
      <div class="dim-top">
        <div class="dim-name">${esc(d.name)}</div>
        <div class="dim-score">${d.score}</div>
      </div>
      <div class="dim-math">
        <span>${esc(d.calc)}</span>
        ${firstP ? `<button class="btn-link" style="font-size:11px;padding:0;" onclick="jumpToCard('p','${firstP.id}')">扣分话术 →</button>` : ''}
      </div>
      <div class="dim-detail" id="dim-det-${d.key}" style="display:none;">
        <div class="type-tags">
          ${d.typesBad.map((t,ti)=>`<span class="ttag ttag-bad">${esc((d.badDeltas && d.badDeltas[ti]) || "−5")} ${esc(t)}</span>`).join("")}
          ${d.typesGood.map(t=>`<span class="ttag ttag-good">+1 ${esc(t)}</span>`).join('')}
        </div>
        <div class="dim-con">${esc(d.conclusion)}</div>
      </div>
      <button class="btn-link dim-toggle" id="dim-btn-${d.key}" onclick="toggleDimDetail('${d.key}')">类型标签与简评 ▾</button>
    </div>`;
  }).join('');
}

const dimOpenState = {};
function toggleDimDetail(key) {
  dimOpenState[key] = !dimOpenState[key];
  const box = document.getElementById('dim-det-' + key);
  const btn = document.getElementById('dim-btn-' + key);
  if (box) box.style.display = dimOpenState[key] ? 'block' : 'none';
  if (btn) btn.textContent = dimOpenState[key] ? '收起 ▴' : '类型标签与简评 ▾';
  syncDimAllBtn();
}
function toggleAllDimDetail() {
  const target = !DATA.scores.dims.every(d => dimOpenState[d.key]);
  DATA.scores.dims.forEach(d => { if (!!dimOpenState[d.key] !== target) toggleDimDetail(d.key); });
  syncDimAllBtn();
}
function syncDimAllBtn() {
  const b = document.getElementById('dim-all-btn');
  if (b) b.textContent = DATA.scores.dims.every(d => dimOpenState[d.key]) ? '收起全部简评' : '展开全部简评';
}

function renderSummary() {
  document.getElementById('summary-list').innerHTML = DATA.summaries.map((s, i) => `
    <div class="card sum-fold-card" style="border-left:3px solid ${i===2?'var(--navy)':'var(--red)'};padding:0;margin-bottom:8px;">
      <button type="button" onclick="toggleSumCard(${i})" style="width:100%;text-align:left;background:transparent;border:none;padding:9px 13px;display:flex;justify-content:space-between;align-items:baseline;gap:10px;cursor:pointer;">
        <span class="sum-hd"><span class="sum-idx">${esc(s.no)}</span><span class="sum-ttl">${esc(s.title)}</span></span>
        <span id="sum-arrow-${i}" style="font-size:11.5px;color:var(--navy);font-weight:500;white-space:nowrap;">展开证据 ▾</span>
      </button>
      <div style="padding:0 13px 10px 48px;">
        <div class="sum-act" style="margin-top:0;font-size:12px;"><b>改进方向</b>　${esc(s.action)}</div>
        <div style="margin-top:5px;display:flex;gap:6px;flex-wrap:wrap;">
          ${(s.links || []).map(l => `<button class="btn btn-sm" onclick="jumpToCard('${l.kind}','${l.id}')">${esc(l.label)} →</button>`).join('')}
        </div>
      </div>
      <div id="sum-evi-${i}" style="display:none;padding:9px 13px 10px 48px;font-size:12px;color:#475467;line-height:1.6;border-top:1px dashed var(--border);background:#fcfcfd;"><b style="color:#1d2939;">原话与数据证据</b>　${rich(s.evidence)}</div>
    </div>`).join('');
}
const sumOpenState = {};
function toggleSumCard(i) {
  sumOpenState[i] = !sumOpenState[i];
  const el = document.getElementById('sum-evi-' + i);
  const ar = document.getElementById('sum-arrow-' + i);
  if (el) el.style.display = sumOpenState[i] ? 'block' : 'none';
  if (ar) ar.textContent = sumOpenState[i] ? '收起 ▴' : '展开证据 ▾';
}

function renderCompliance() {
  document.getElementById('comp-summary-note').textContent = DATA.complianceSummaryText || ('概述：共 ' + DATA.compliance.length + ' 类提醒 · 仅作通用提醒，非法律结论');
  document.getElementById('comp-grid').innerHTML = DATA.compliance.map(c => `
    <div class="comp-item"><b>${esc(c.level)}</b>${esc(c.text)}</div>`).join('');
}

function renderLearning() {
  document.getElementById('learn-grid').innerHTML = DATA.learning.map(l => `
    <div class="learn-card">
      <div class="learn-title">${esc(l.title)}</div>
      <div class="learn-body">${esc(l.how)}</div>
      <div class="learn-check">验收方式：${esc(l.check)}</div>
    </div>`).join('');
}

function renderEvidence() {
  const e = DATA.evidenceQuality;
  const block = (title, arr) => `<div class="eq-box"><h4>${title}</h4><ul>${arr.map(x=>`<li>${esc(x)}</li>`).join('')}</ul></div>`;
  document.getElementById('eq-grid').innerHTML = block('本场实际使用的证据', e.used) + block('数据缺口与模型说明', e.gaps) + block('口径与对齐假设', e.assumptions);
  document.getElementById('eq-cross').innerHTML = `<b>交叉核验结果：</b>${esc(e.crossCheck)}`;
  document.getElementById('eq-summary-note').textContent = DATA.eqSummaryText || '';
}

/* ---------- 话术卡片与折叠 ---------- */
function modCounts(mkey) {
  if (mkey === 'advice') return { p: 0, g: 0 };
  return {
    p: DATA.problems.filter(p => p.modules.includes(mkey)).length,
    g: DATA.goods.filter(g => g.modules.includes(mkey)).length
  };
}
function renderModTabs() {
  document.getElementById('mod-tabs').innerHTML = DATA.modules.map(m => {
    const c = modCounts(m.key);
    const cntTxt = m.key === 'advice' ? '速查' : String(c.p + c.g);
    const tipAttr = m.key === 'advice' ? '查看立即可替换的 3 组旧话与新话对照' : `关联 ${c.p} 张问题话术卡、${c.g} 张优秀话术卡。同一张卡可在多个业务视角下查看，计分只算一次。`;
    return `<button class="mod-tab ${state.mod===m.key?'active':''}" data-mod="${m.key}" onclick="switchMod('${m.key}')">
      <span>${esc(m.name)}</span><span class="cnt" data-tip="${esc(tipAttr)}">${esc(cntTxt)}</span>
    </button>`;
  }).join('');
}
function switchMod(key) { state.mod = key; state.kind = 'all'; state.page = 1; renderModTabs(); renderModContent(); }
function setKind(k) { state.kind = k; state.page = 1; renderModContent(); }
function setPage(n) { state.page = n; renderModContent(); }

function quoteHtml(q) {
  const r = q.resolved;
  return `<div class="quote-box">
    <div class="q-meta">
      <span>开播后约 ${esc(r.approxRel)}（北京 ${esc(r.bj)}）</span>
      <span>· 转写区间 ${esc(r.relRange)}</span>
      ${q.label ? `<span class="badge badge-gray">${esc(q.label)}</span>` : ''}
    </div>
    <div class="q-text">${rich(r.text)}</div>
  </div>`;
}

function cardCommentCompact(p) {
  const arr = p.commentPairs || [];
  if (!arr.length) return quoteHtml(p.quotes[0]);
  const pair = arr[Math.min(1, arr.length - 1)];
  return `<div class="quote-box">
    <div class="q-meta"><span>书面评论对照（昵称已脱敏）</span></div>
    <div class="pair-row" style="margin-bottom:3px;"><span class="pair-tag pt-a">观众 ${esc(pair.question.bj)}</span>${esc(pair.question.text)}</div>
    <div class="pair-row"><span class="pair-tag pt-b">官方 ${esc(pair.reply.bj)}</span>${esc(pair.reply.text)}</div>
  </div>`;
}

function commentEvidenceHtml(p) {
  const s = DATA.commentSummary;
  const sampleLabel = s.merchantCount === 0 ? '官方账号本场无书面回复记录。' : (s.uniqueBodyCount === 1 ? '去掉开头 @昵称 后正文一字不差，全部为同一句模板（“' + esc(s.sampleReply) + '”）。' : '去掉开头 @昵称 后共 ' + s.uniqueBodyCount + ' 种正文，最常出现的模板为（“' + esc(s.sampleReply) + '”）。');
  return `<div>
    ${(p.commentPairs || []).map(pair => `<div class="pair-item">
      <div class="pair-row"><span class="pair-tag pt-a">观众 ${esc(pair.question.bj)}</span><b>${esc(pair.question.nick)}</b>：${esc(pair.question.text)}</div>
      <div class="pair-row"><span class="pair-tag pt-b">官方 ${esc(pair.reply.bj)}</span><b>${esc(pair.reply.nick)}</b>：${esc(pair.reply.text)}</div>
    </div>`).join('')}
    <div class="cmt-pair-summary">全量核对：官方账号共发出 ${s.merchantCount} 条评论回复，${sampleLabel}同场观众评论 ${s.audienceCount} 条、去重观众 ${s.audienceUsers} 人。</div>
  </div>`;
}

function problemCardHtml(p, expanded) {
  const head = `<div class="rcard-head">
    <div class="rcard-title">
      <span class="badge badge-red">问题话术</span>
      <span class="rcard-type">${esc(p.type)}</span>
      <span class="badge badge-gray">${esc(p.dimName)}</span>
      <span class="badge badge-red">${esc(p.deltaBadge || '−5 分')}</span>
    </div>
    <div class="rcard-actions">
      <button class="btn-link" onclick="openCardSegs('${p.id}','p')">上下文逐字稿</button>
      <button class="btn btn-sm" onclick="toggleCard('p','${p.id}')">${expanded ? '收起 ▴' : '展开详情 ▾'}</button>
    </div>
  </div>`;
  if (!expanded) {
    return `<article class="rcard prob-card is-collapsed" id="card-${p.id}">
      ${head}
      <div class="compact-grid">
        <div class="cell">
          <div class="block-label">原话摘录与一句话诊断</div>
          ${p.commentEvidence ? cardCommentCompact(p) : quoteHtml(p.quotes[0])}
          <div class="short-note">${esc(p.shortNote)}</div>
        </div>
        <div class="cell">
          <div class="block-label">优化话术 · 推荐版可直接念</div>
          <div class="rec-box">
            <div class="rec-style"><span>${esc(p.rewrites[p.recommended].style)}</span><span class="badge badge-navy">推荐</span></div>
            <div class="rec-text">${rich(p.rewrites[p.recommended].text)}</div>
          </div>
        </div>
        <div class="cell">
          <div class="block-label">提升要点</div>
          <ol class="points-list">${p.points.slice(0,2).map(pt => `<li>${esc(pt)}</li>`).join('')}</ol>
          <div class="expand-row">
            <span class="sub-note">共 4 种口吻与完整证据</span>
            <button class="btn-link" onclick="toggleCard('p','${p.id}')">展开 ↓</button>
          </div>
        </div>
      </div>
    </article>`;
  }
  const tones = p.rewrites.map((r, i) => `
    <div class="tone-box ${i===p.recommended?'rec':''}">
      <div class="tone-head"><span>${esc(r.style)}</span>${i===p.recommended?'<span class="badge badge-navy">推荐版</span>':''}</div>
      <div class="tone-text">${rich(r.text)}</div>
    </div>`).join('');
  const quotesBlock = p.commentEvidence ? commentEvidenceHtml(p) : `<div>${p.quotes.map(q => quoteHtml(q)).join('')}</div>`;
  return `<article class="rcard prob-card is-expanded" id="card-${p.id}">
    ${head}
    <div class="grid-r1">
      <div class="cell">
        <div class="block-label">原话摘录 · 逐字引用（保留转写原字）</div>
        ${quotesBlock}
        <div class="ctx-sum"><b>语境还原（概述，非原话）</b>　${esc(p.contextSummary)}</div>
      </div>
      <div class="cell">
        <div class="block-label">问题诊断与计分</div>
        <div class="diag-text">${esc(p.diagnosis)}</div>
        <div class="diag-sub"><b>同类复现（不重复计分）</b>　${rich(p.recurrence)}</div>
        <div class="diag-sub signal"><b>数据旁证</b> ${tipIco('seconds60')}　${esc(p.evidenceSignal)}<div style="color:#667085;margin-top:3px;">${esc(p.sideEvidenceNote)}</div></div>
        ${p.extraTemplate ? `<div class="tmpl-box" style="font-size:12px;">${esc(p.extraTemplate)}</div>` : ''}
        ${p.complianceFlag ? `<div class="compliance-box">${esc(p.complianceFlag)}</div>` : ''}
        <div class="diag-score">${esc(p.changes)}</div>
      </div>
    </div>
    <div class="grid-r2">
      <div class="cell">
        <div class="block-label">优化话术 · 4 种第一人称口吻可直接念（未知数字已留核对位）</div>
        <div class="tone-grid">${tones}</div>
      </div>
      <div class="cell">
        <div class="block-label">提升要点</div>
        <ol class="points-list">${p.points.map(pt => `<li>${esc(pt)}</li>`).join('')}</ol>
      </div>
    </div>
  </article>`;
}

function goodCardHtml(g, expanded) {
  const head = `<div class="rcard-head">
    <div class="rcard-title">
      <span class="badge badge-green">优秀话术</span>
      <span class="rcard-type">${esc(g.type)}</span>
      <span class="badge badge-gray">${esc(g.dimName)}</span>
      <span class="badge badge-green">+1 分</span>
    </div>
    <div class="rcard-actions">
      <button class="btn-link" onclick="openCardSegs('${g.id}','g')">上下文逐字稿</button>
      <button class="btn btn-sm" onclick="toggleCard('g','${g.id}')">${expanded ? '收起 ▴' : '展开详情 ▾'}</button>
    </div>
  </div>`;
  if (!expanded) {
    return `<article class="rcard good-card is-collapsed" id="card-${g.id}">
      ${head}
      <div class="compact-grid">
        <div class="cell">
          <div class="block-label">原话摘录与亮点</div>
          ${quoteHtml(g.quotes[0])}
          <div class="short-note">${esc(g.shortNote)}</div>
        </div>
        <div class="cell">
          <div class="block-label">可直接套的句式模板</div>
          <div class="tmpl-box" style="margin-bottom:0;">${rich(g.template)}</div>
        </div>
        <div class="cell">
          <div class="block-label">适用边界提醒</div>
          <div class="short-note">${rich(g.boundary)}</div>
          <div class="expand-row">
            <span class="sub-note">看变量位与好在哪</span>
            <button class="btn-link" onclick="toggleCard('g','${g.id}')">展开 ↓</button>
          </div>
        </div>
      </div>
    </article>`;
  }
  return `<article class="rcard good-card is-expanded" id="card-${g.id}">
    ${head}
    <div class="grid-r1">
      <div class="cell">
        <div class="block-label">原话摘录 · 逐字引用</div>
        ${g.quotes.map(q => quoteHtml(q)).join('')}
        <div class="ctx-sum"><b>语境还原（概述，非原话）</b>　${esc(g.contextSummary)}</div>
      </div>
      <div class="cell">
        <div class="block-label">好在哪与复现情况</div>
        <div class="diag-text">${esc(g.goodWhy)}</div>
        <div class="diag-sub"><b>同类复现</b>　${esc(g.recurrence)}</div>
        <div class="diag-score good-score">优秀类型加分：整场同类型只计一次，${esc(g.dimName)} +1 分</div>
      </div>
    </div>
    <div class="grid-r2">
      <div class="cell">
        <div class="block-label">照着套的句式模板（括号内为变量位）</div>
        <div class="tmpl-box">${rich(g.template)}</div>
        <div class="var-note"><b>变量位</b>　${esc(g.variables)}</div>
      </div>
      <div class="cell">
        <div class="block-label">适用边界（什么情况下别这么用）</div>
        <div class="short-note">${rich(g.boundary)}</div>
      </div>
    </div>
  </article>`;
}

function getModuleItems(mkey, kind) {
  if (kind === 'problem') return DATA.problems.filter(p => p.modules.includes(mkey)).map(obj => ({ kind: 'p', obj }));
  if (kind === 'good') return DATA.goods.filter(g => g.modules.includes(mkey)).map(obj => ({ kind: 'g', obj }));
  return [
    ...DATA.problems.filter(p => p.modules.includes(mkey)).map(obj => ({ kind: 'p', obj })),
    ...DATA.goods.filter(g => g.modules.includes(mkey)).map(obj => ({ kind: 'g', obj }))
  ];
}

function adviceTabHtml() {
  const quick = DATA.quickSwaps || [];
  return `
    <div class="block-label" style="font-size:12.5px;margin-bottom:6px;">三句立即可替换的话（旧说法 → 新说法）</div>
    <div class="quick-3">
      ${quick.map(q => `<div class="q3-row">
        <div class="q3-cell" style="font-weight:700;">${esc(q.scene)}</div>
        <div class="q3-cell q3-old">${esc(q.old)}</div>
        <div class="q3-cell q3-new">${esc(q.nw)} <button class="btn-link" onclick="jumpToCard('p','${q.cid}')">看完整改写 →</button></div>
      </div>`).join('')}
    </div>
    <button class="btn btn-sm" onclick="document.getElementById('sec-learn').scrollIntoView({behavior:'smooth'})">查看下方配套学习计划 ↓</button>`;
}

function renderModContent() {
  const m = DATA.modules.find(x => x.key === state.mod);
  const box = document.getElementById('mod-content');
  if (m.key === 'advice') {
    box.innerHTML = `<div class="mod-brief"><div class="mod-brief-main">${esc(m.brief)}</div><div class="mod-brief-tip">落地建议：${esc(m.tip)}</div></div>` + adviceTabHtml();
    return;
  }
  const c = modCounts(m.key);
  const list = getModuleItems(m.key, state.kind);
  const per = 3;
  const totalPages = Math.max(1, Math.ceil(list.length / per));
  if (state.page > totalPages) state.page = totalPages;
  const start = (state.page - 1) * per;
  const slice = list.slice(start, start + per);
  const cardsHtml = slice.map(item => item.kind === 'p' ? problemCardHtml(item.obj, state.expanded.has('p:'+item.obj.id)) : goodCardHtml(item.obj, state.expanded.has('g:'+item.obj.id))).join('');

  let pagesBtns = '';
  for (let i = 1; i <= totalPages; i++) pagesBtns += `<button class="${i===state.page?'cur':''}" onclick="setPage(${i})">${i}</button>`;
  box.innerHTML = `
    <div class="mod-brief">
      <div class="mod-brief-main">${esc(m.brief)}</div>
      <div class="mod-brief-tip">教练建议：${esc(m.tip)}</div>
    </div>
    <div class="filter-bar">
      <div class="filter-pills">
        <button class="fpill ${state.kind==='all'?'active':''}" onclick="setKind('all')">全部（${c.p + c.g}）</button>
        <button class="fpill ${state.kind==='problem'?'active':''}" ${c.p===0?'disabled style="opacity:.4;cursor:default;"':''} onclick="setKind('problem')">只看问题（${c.p}）</button>
        <button class="fpill ${state.kind==='good'?'active':''}" ${c.g===0?'disabled style="opacity:.4;cursor:default;"':''} onclick="setKind('good')">只看优秀（${c.g}）</button>
      </div>
      <span class="sub-note">每页 3 条 · 折叠态保留核心原话、推荐话术和句式模板 · 提示：鼠标停留 ? 看口径批注</span>
    </div>
    <div id="cards-holder">${cardsHtml}</div>
    <div class="pager">
      <button ${state.page<=1?'disabled':''} onclick="setPage(${state.page-1})">上一页</button>
      ${pagesBtns}
      <button ${state.page>=totalPages?'disabled':''} onclick="setPage(${state.page+1})">下一页</button>
      <span class="pager-info">共 ${list.length} 条，第 ${state.page} / ${totalPages} 页</span>
    </div>`;
}

function toggleCard(kind, id) {
  const key = kind + ':' + id;
  const willExpand = !state.expanded.has(key);
  if (willExpand) state.expanded.add(key); else state.expanded.delete(key);
  const obj = (kind === 'p' ? DATA.problems : DATA.goods).find(x => x.id === id);
  const el = document.getElementById('card-' + id);
  if (el && obj) {
    const html = kind === 'p' ? problemCardHtml(obj, willExpand) : goodCardHtml(obj, willExpand);
    el.outerHTML = html;
  }
}

function setPageExpanded(flag) {
  const list = getModuleItems(state.mod, state.kind);
  const start = (state.page - 1) * 3;
  list.slice(start, start + 3).forEach(item => {
    const key = item.kind + ':' + item.obj.id;
    if (flag) state.expanded.add(key); else state.expanded.delete(key);
  });
  renderModContent();
}

function jumpToCard(kind, id) {
  const item = (kind === 'p' ? DATA.problems : DATA.goods).find(x => x.id === id);
  if (!item) return;
  closeOverlay();
  state.mod = item.primaryModule;
  state.kind = 'all';
  state.expanded.add(kind + ':' + id);
  const modList = getModuleItems(state.mod, 'all');
  const idx = modList.findIndex(x => x.obj.id === id);
  state.page = idx >= 0 ? Math.floor(idx / 3) + 1 : 1;
  renderModTabs();
  renderModContent();
  setTimeout(() => {
    const el = document.getElementById('card-' + id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      el.classList.add('flash');
      setTimeout(() => el.classList.remove('flash'), 2400);
    }
  }, 60);
}

/* ---------- 二级页：数据复盘总览与逐字稿精读 ---------- */
function openOverlay(tab) {
  state.ovOpen = true;
  if (tab) state.ovTab = tab;
  document.getElementById('ov').classList.add('open');
  document.body.style.overflow = 'hidden';
  renderOverlay(true);
}
function closeOverlay() {
  state.ovOpen = false;
  document.getElementById('ov').classList.remove('open');
  if (!document.getElementById('ov-result').classList.contains('open')) document.body.style.overflow = '';
}
function setOvTab(t) { state.ovTab = t; renderOverlay(true); }
function scrollOvTo(id) {
  const el = document.getElementById(id);
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function openCardSegs(id, kind) {
  const item = (kind === 'p' ? DATA.problems : DATA.goods).find(x => x.id === id);
  const firstSeg = item && item.segNos && item.segNos.length ? item.segNos[0] : null;
  state.ovOpen = true;
  state.ovTab = 'seg';
  state.segScope = 'all';
  state.segQuery = '';
  document.getElementById('ov').classList.add('open');
  document.body.style.overflow = 'hidden';
  if (firstSeg) { openSegByNo(firstSeg); }
  else { renderOverlay(true); }
}

function openSegByNo(segNo) {
  state.ovTab = 'seg';
  state.segScope = 'all';
  state.segQuery = '';
  const list = getFilteredSegs();
  const idx = list.findIndex(s => s.no === segNo);
  state.segPage = idx >= 0 ? Math.floor(idx / 4) + 1 : 1;
  state.hlSeg = segNo;
  renderOverlay(true);
  setTimeout(() => {
    const el = document.getElementById('seg-no-' + segNo);
    if (el) el.scrollIntoView({ behavior: 'auto', block: 'start' });
  }, 60);
}
function openSegFromEvent(segNo) { openSegByNo(segNo); }

function jumpToCommentSeg(relSec) {
  const targetSec = Math.max(0, relSec);
  let best = DATA.segments[0];
  for (const s of DATA.segments) {
    const parts = s.relRange.split('–');
    const toSec = mmss => { const [a,b] = mmss.split(':').map(Number); return a*60+b; };
    const st = toSec(parts[0]), en = toSec(parts[1] || parts[0]);
    if (targetSec >= st && targetSec <= en + 10) { best = s; break; }
    if (st <= targetSec) best = s;
  }
  openSegByNo(best.no);
}

function setSegScope(s) { state.segScope = s; state.segPage = 1; renderOverlay(true); }
function onSegQueryInput(q) {
  state.segQuery = q;
  state.segPage = 1;
  const area = document.getElementById('seg-list-area');
  if (area) area.innerHTML = buildSegListHtml();
}
function setSegPage(p) {
  state.segPage = p;
  renderOverlay(false);
  const anchor = document.getElementById('seg-top-anchor');
  if (anchor) anchor.scrollIntoView({ behavior: 'auto', block: 'start' });
}

function setCmtPage(p) {
  state.cmtPage = p;
  const area = document.getElementById('cmt-table-area');
  if (area) {
    area.innerHTML = buildCommentsHtml();
    area.scrollIntoView({ behavior: 'auto', block: 'nearest' });
  } else renderOverlay(false);
}
function setTlFilter(f) { state.tlFilter = f; state.tlPage = 1; refreshTlArea(); }
function setTlPage(p) { state.tlPage = p; refreshTlArea(); }

function getFilteredSegs() {
  return DATA.segments.filter(s => {
    if (state.segScope === 'marked' && s.problemIds.length === 0 && s.goodIds.length === 0 && s.tag !== '风险观察') return false;
    if (state.segQuery) {
      const q = state.segQuery.toLowerCase();
      return s.text.toLowerCase().includes(q) || s.topic.toLowerCase().includes(q);
    }
    return true;
  });
}

function buildSegListHtml() {
  const list = getFilteredSegs();
  const per = 4;
  const tp = Math.max(1, Math.ceil(list.length / per));
  if (state.segPage > tp) state.segPage = tp;
  const slice = list.slice((state.segPage-1)*per, state.segPage*per);
  const tagBadge = tag => tag === '优秀' ? '<span class="badge badge-green">优秀</span>' : tag === '中性' ? '<span class="badge badge-gray">中性</span>' : `<span class="badge badge-red">${esc(tag)}</span>`;
  let pb = `<button ${state.segPage<=1?'disabled':''} onclick="setSegPage(${state.segPage-1})">上一页</button>`;
  for (let i=1;i<=tp;i++) pb += `<button class="${i===state.segPage?'cur':''}" onclick="setSegPage(${i})">${i}</button>`;
  pb += `<button ${state.segPage>=tp?'disabled':''} onclick="setSegPage(${state.segPage+1})">下一页</button><span class="pager-info">筛选后共 ${list.length} 段，每页 4 段</span>`;
  return `
    ${slice.length ? slice.map(s => `<div class="seg-card ${state.hlSeg===s.no?'hl':''}" id="seg-no-${s.no}">
      <div class="seg-top">
        <div class="seg-title">第 ${String(s.no).padStart(2,'0')} 段 · ${esc(s.topic)}</div>
        <div>${tagBadge(s.tag)}</div>
      </div>
      <div class="seg-meta">
        <span>开播后 ${esc(s.relRange)}</span>
        <span>北京时间 ${esc(s.bjRange)}</span>
        <span>转写第 ${s.startLine}–${s.endLine} 行</span>
      </div>
      <div class="seg-text">${rich(s.text)}</div>
      <div class="seg-note"><b>复盘短注</b>　${esc(s.note)}</div>
      ${(s.problemIds.length || s.goodIds.length) ? `<div class="seg-links">
        ${s.problemIds.map(id => `<button class="btn btn-primary btn-sm" onclick="jumpToCard('p','${id}')">${P_NUM[id]}（看原话诊断与改写）</button>`).join('')}
        ${s.goodIds.map(id => `<button class="btn btn-sm" onclick="jumpToCard('g','${id}')">${G_NUM[id]}（看句式模板）</button>`).join('')}
      </div>` : ''}
    </div>`).join('') : '<div class="card">没有匹配关键词的段落，换个词试试。</div>'}
    <div class="pager">${pb}</div>`;
}

/* ---------- SVG 曲线绘制 ---------- */
function buildOnlineChartSvg() {
  const arr = DATA.curve, n = arr.length;
  const maxY = (DATA.curveMeta && DATA.curveMeta.maxOnlineY) || 25, yStep = (DATA.curveMeta && DATA.curveMeta.onlineYStep) || 5;
  const L = 42, R = 1144, T = 54, B = 204, PW = R - L, PH = B - T;
  const xAt = i => L + (n > 1 ? (i/(n-1)) : 0)*PW;
  const yAt = v => B - (v/maxY)*PH;
  let s = `<svg id="online-svg" viewBox="0 0 1160 232" style="width:100%;height:auto;display:block;">`;
  for (let y=0; y<=maxY; y+=yStep) {
    const yy = yAt(y);
    s += `<line x1="${L}" y1="${yy}" x2="${R}" y2="${yy}" stroke="${y===0?'#cfd5df':'#eef2f6'}" stroke-width="1"/>`;
    s += `<text x="${L-6}" y="${yy+3}" text-anchor="end" font-size="10" fill="#667085">${y}</text>`;
  }
  s += `<text x="${L+2}" y="${T-8}" font-size="10.5" fill="#1d3b5a" font-weight="700">每分钟在线人数（人）</text>`;
  // 事件竖线与可点击标签
  DATA.curveEvents.forEach((ev, i) => {
    const idx = arr.findIndex(p => p.t === ev.t);
    if (idx < 0) return;
    const x = xAt(idx);
    const col = ev.kind === 'good' ? '#067647' : ev.kind === 'lead' ? '#b54708' : '#b42318';
    s += `<line x1="${x}" y1="${T-8}" x2="${x}" y2="${B}" stroke="${col}" stroke-width="1" stroke-dasharray="3,3" opacity="0.55"/>`;
    const py = (i % 2 === 0) ? 2 : 23;
    const pw = 40 + Array.from(ev.label).length * 11 + 16;
    let px = x - pw/2;
    px = Math.max(L, Math.min(R - pw, px));
    s += `<g class="ev-flag" onclick="openSegFromEvent(${ev.segNo})">
      <rect x="${px.toFixed(1)}" y="${py}" width="${pw}" height="19" rx="4" fill="${col}"/>
      <text x="${(px+pw/2).toFixed(1)}" y="${py+13}" text-anchor="middle" font-size="10" fill="#ffffff">${esc(ev.t)} ${esc(ev.label)}</text>
    </g>`;
  });
  // 面积与折线
  const pts = arr.map((p, i) => `${xAt(i).toFixed(1)},${yAt(p.on).toFixed(1)}`).join(' ');
  s += `<polygon points="${L},${B} ${pts} ${xAt(n-1).toFixed(1)},${B}" fill="#d9e8f7" opacity="0.65"/>`;
  s += `<polyline points="${pts}" fill="none" stroke="#1d3b5a" stroke-width="2.2"/>`;
  // x 轴刻度（每 5 分钟）
  for (let i=0; i<n; i+=5) {
    s += `<text x="${xAt(i).toFixed(1)}" y="${B+18}" text-anchor="middle" font-size="10.5" fill="#667085">${arr[i].t}</text>`;
  }
  s += `<line id="curve-cross" y1="${T}" y2="${B}" stroke="#344054" stroke-width="1" style="display:none;"/>`;
  s += `<rect x="${L}" y="${T}" width="${PW}" height="${PH}" fill="transparent" onmousemove="onCurveMove(event)" onmouseleave="onCurveLeave()"/>`;
  s += `</svg>`;
  return s;
}

function onCurveMove(e) {
  const svg = document.getElementById('online-svg');
  const wrap = document.getElementById('online-chart-wrap');
  const tip = document.getElementById('curve-hover-tip');
  const cross = document.getElementById('curve-cross');
  if (!svg || !wrap || !tip || !cross) return;
  const rect = svg.getBoundingClientRect();
  const scaleX = 1160 / rect.width;
  const mouseSvgX = (e.clientX - rect.left) * scaleX;
  const arr = DATA.curve, n = arr.length;
  const L = 42, R = 1144, B = 204, PH = 150, maxY = 25;
  const frac = Math.max(0, Math.min(1, (mouseSvgX - L) / (R - L)));
  const idx = Math.round(frac * (n - 1));
  const p = arr[idx];
  const xSvg = L + (n > 1 ? (idx/(n-1)) : 0)*(R-L);
  cross.setAttribute('x1', xSvg); cross.setAttribute('x2', xSvg);
  cross.style.display = 'block';
  tip.innerHTML = `<b>北京 ${esc(p.t)}</b><br>在线 ${p.on} 人 ｜ 评论 ${p.cm} 次 ｜ 小风车点击 ${p.wm} 次 ｜ 留资 ${p.cl} 人`;
  tip.style.display = 'block';
  const wrapRect = wrap.getBoundingClientRect();
  let left = e.clientX - wrapRect.left + 14;
  if (left + tip.offsetWidth > wrapRect.width - 4) left = e.clientX - wrapRect.left - tip.offsetWidth - 12;
  tip.style.left = Math.max(4, left) + 'px';
  tip.style.top = '56px';
}
function onCurveLeave() {
  const tip = document.getElementById('curve-hover-tip');
  const cross = document.getElementById('curve-cross');
  if (tip) tip.style.display = 'none';
  if (cross) cross.style.display = 'none';
}

function buildMiniBarSvg(key, color, maxY, unit, topLabel) {
  const arr = DATA.curve, n = arr.length;
  const L = 28, R = 372, T = 14, B = 116, PW = R - L, PH = B - T;
  const xAt = i => L + (n > 1 ? (i/(n-1)) : 0)*PW;
  let s = `<svg viewBox="0 0 380 138" style="width:100%;height:auto;display:block;">`;
  s += `<line x1="${L}" y1="${T}" x2="${R}" y2="${T}" stroke="#f1f3f7"/>`;
  s += `<line x1="${L}" y1="${B}" x2="${R}" y2="${B}" stroke="#d0d5dd"/>`;
  s += `<text x="${L-5}" y="${T+4}" text-anchor="end" font-size="9.5" fill="#667085">${maxY}</text>`;
  s += `<text x="${L-5}" y="${B}" text-anchor="end" font-size="9.5" fill="#667085">0</text>`;
  // 事件参考竖线
  DATA.curveEvents.forEach(ev => {
    const idx = arr.findIndex(p => p.t === ev.t);
    if (idx >= 0) s += `<line x1="${xAt(idx).toFixed(1)}" y1="${T}" x2="${xAt(idx).toFixed(1)}" y2="${B}" stroke="#d0d5dd" stroke-dasharray="2,3" stroke-width="1"/>`;
  });
  arr.forEach((p, i) => {
    const v = p[key] || 0;
    if (v > 0) {
      const h = Math.max(2, (v/maxY)*PH);
      const x = xAt(i) - 2.1;
      s += `<rect x="${x.toFixed(1)}" y="${(B-h).toFixed(1)}" width="4.2" height="${h.toFixed(1)}" rx="1" fill="${color}"><title>${p.t}：${v} ${unit}</title></rect>`;
    }
  });
  for (let i=0; i<n; i+=10) {
    s += `<text x="${xAt(i).toFixed(1)}" y="${B+15}" text-anchor="middle" font-size="9.5" fill="#667085">${arr[i].t}</text>`;
  }
  s += `<text x="${R}" y="${T+2}" text-anchor="end" font-size="9.5" fill="#667085">峰值 ${Math.max(...arr.map(p=>p[key]||0))} ${unit}</text>`;
  s += `</svg>`;
  return s;
}

function buildCurveEventsTableHtml() {
  const filters = [['all','全部'],['问题','只看问题'],['优秀','只看优秀']];
  const rows = DATA.timeline.filter(r => state.tlFilter === 'all' || r.tag === state.tlFilter);
  const per = 4;
  const tp = Math.max(1, Math.ceil(rows.length / per));
  if (state.tlPage > tp) state.tlPage = tp;
  const slice = rows.slice((state.tlPage-1)*per, state.tlPage*per);
  const body = slice.map(r => {
    const kind = r.cardKind || '', cid = r.cardId || '';
    const cardRef = cid ? (kind + ':' + cid) : '';
    const onClick = cardRef ? `jumpToCard('${kind}','${cid}');` : '';
    return `<tr>
      <td style="white-space:nowrap;">${esc(r.time)}</td>
      <td>${esc(r.module)}</td>
      <td><span class="badge ${r.tag==='问题'?'badge-red':(r.tag==='中性'?'badge-gray':'badge-green')}">${esc(r.tag)}</span></td>
      <td><div style="color:#1d2939;font-weight:500;">${rich(r.quote)}</div><div style="color:#667085;font-size:11.5px;margin-top:2px;">${esc(r.note)}</div></td>
      <td class="${r.delta.indexOf('−')>=0?'minus':'plus'}">${esc(r.delta)}</td>
      <td>${cardRef ? `<button class="btn-link" onclick="${onClick}">看卡片</button>` : '—'}</td>
    </tr>`;
  }).join('');
  let pb = `<button ${state.tlPage<=1?'disabled':''} onclick="setTlPage(${state.tlPage-1})">上一页</button>`;
  for (let i=1;i<=tp;i++) pb += `<button class="${i===state.tlPage?'cur':''}" onclick="setTlPage(${i})">${i}</button>`;
  pb += `<button ${state.tlPage>=tp?'disabled':''} onclick="setTlPage(${state.tlPage+1})">下一页</button><span class="pager-info">共 ${rows.length} 条，每页 4 条</span>`;
  return `
    <div class="filter-bar" style="margin-bottom:8px;">
      <span class="sub-note">点击右侧“看卡片”跳回一级对应话术卡 · 点击“筛选”只看问题或优秀</span>
      <div class="filter-pills">${filters.map(f => `<button class="fpill ${state.tlFilter===f[0]?'active':''}" onclick="setTlFilter('${f[0]}')">${f[1]}</button>`).join('')}</div>
    </div>
    <div class="table-wrap"><table class="tl-table">
      <thead><tr><th style="width:180px;">时间（北京 / 开播后）</th><th style="width:120px;">业务环节</th><th style="width:62px;">标签</th><th>代表原话与信号摘要</th><th style="width:80px;">计分</th><th style="width:74px;">关联</th></tr></thead>
      <tbody>${body}</tbody>
    </table></div>
    <div class="pager">${pb}</div>`;
}

function buildCommentsHtml() {
  const list = DATA.commentsView.filter(c => !c.isMerchant);
  const per = 4;
  const tp = Math.max(1, Math.ceil(list.length / per));
  if (state.cmtPage > tp) state.cmtPage = tp;
  const slice = list.slice((state.cmtPage-1)*per, state.cmtPage*per);
  let pb = `<button ${state.cmtPage<=1?'disabled':''} onclick="setCmtPage(${state.cmtPage-1})">上一页</button>`;
  for (let i=1;i<=tp;i++) pb += `<button class="${i===state.cmtPage?'cur':''}" onclick="setCmtPage(${i})">${i}</button>`;
  pb += `<button ${state.cmtPage>=tp?'disabled':''} onclick="setCmtPage(${state.cmtPage+1})">下一页</button><span class="pager-info">共 ${list.length} 条观众评论，每页 4 条</span>`;
  return `
    <div class="filter-bar" style="margin-top:12px;margin-bottom:8px;">
      <span class="sub-note">观众评论记录（仅观众发言，官方模板回复不进入本列表）· 点“定位逐字稿”核对该时刻前后的主播口播</span>
      <span class="sub-note">每页 4 条</span>
    </div>
    <div class="table-wrap"><table class="tl-table">
      <thead><tr><th style="width:135px;">时间</th><th style="width:100px;">观众编号</th><th>评论原文</th><th style="width:100px;">核对口播</th></tr></thead>
      <tbody>${slice.map(c => `<tr>
        <td style="white-space:nowrap;">北京 ${esc(c.bj)}<div style="font-size:11px;color:#98a2b3;">开播后约 ${esc(c.rel)}</div></td>
        <td><span class="badge badge-gray">${esc(c.nick)}</span></td>
        <td style="color:#1d2939;">${esc(c.text)}</td>
        <td><button class="btn-link" onclick="jumpToCommentSeg(${c.relSec})">定位逐字稿</button></td>
      </tr>`).join('')}</tbody>
    </table></div>
    <div class="pager">${pb}</div>`;
}

function buildDataOverviewHtml() {
  return `
    <div class="ov-anchor-bar">
      <button onclick="scrollOvTo('d-screen')">直播大屏（含漏斗）</button>
      <button onclick="scrollOvTo('d-curve')">直播曲线</button>
      <button onclick="scrollOvTo('d-cmt')">评论内容分析</button>
      <button onclick="scrollOvTo('d-tl')">话术对照表</button>
      <button onclick="scrollOvTo('d-review')" style="border-color:var(--navy);color:var(--navy);">数据复盘结论 ↓</button>
    </div>

    <div class="ov-sec" id="d-screen">
      <div class="ov-sec-head">
        <div class="ov-sec-title">直播大屏与转化漏斗 <span class="sub-note" style="font-weight:400;">大屏指标还原 · 转化漏斗与画像漏斗并排</span></div>
        <span class="sub-note">红色高亮为异常项 · 悬停 ? 查看口径与精确原值</span>
      </div>
      <div class="big-screen">
        <div class="bs-head">
          <div class="bs-title">${esc(DATA.meta.store)} · 直播数据大屏</div>
          <div class="bs-sub">${esc(DATA.meta.date)} ${esc(DATA.meta.timeRange)} ｜ 主题 ${esc(DATA.meta.roomTitle)} ｜ 来源：懂车云店直播大屏</div>
        </div>
        <div class="bs-groups">
          ${DATA.screenGroups.map(g => `<div class="bs-group">
            <div class="bs-group-title">${esc(g.title)}</div>
            <div class="bs-items">
              ${g.items.map(it => `<div class="bs-item">
                <div class="bs-item-name">${esc(it.name)} ${tipIcoHtml(it.tip)}</div>
                <div class="bs-item-val ${it.hot?'hot':''}">${esc(it.val)}</div>
              </div>`).join('')}
            </div>
          </div>`).join('')}
        </div>
      </div>
      <div class="traffic-flat">
        <div style="font-size:12px;font-weight:700;color:#344054;white-space:nowrap;">流量来源结构 ${tipIcoHtml(DATA.traffic.tip)}</div>
        <div style="font-size:11.5px;white-space:nowrap;"><b style="color:var(--navy);">付费 ${esc(DATA.traffic.paidPct)}</b> · <b style="color:#4a90d9;">自然 ${esc(DATA.traffic.naturalPct)}</b></div>
        <div class="traffic-bar" style="flex:1;min-width:150px;margin:0;"><div class="traffic-paid" style="width:${DATA.traffic.paidWidth}%;"></div><div class="traffic-natural" style="width:${DATA.traffic.naturalWidth}%;"></div></div>
        <span class="sub-note" style="font-size:11px;">${esc(DATA.traffic.compNote)}</span>
      </div>
      <div class="pf-grid">
        <div class="flat-panel">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;flex-wrap:wrap;margin-bottom:2px;">
            <span style="font-size:12.5px;font-weight:700;color:#344054;">转化漏斗 ${tipIcoHtml(DATA.funnelTip)}</span>
            <span class="sub-note" style="font-size:10.5px;">单位：人</span>
          </div>
          <div class="sub-note" style="font-size:10.5px;margin-bottom:8px;">曝光 → 场观 → 互动 → 线索</div>
          ${DATA.funnelMain.map((st, i) => `<div style="display:flex;align-items:center;gap:6px;margin-bottom:6px;">
              <div style="width:28px;font-size:11px;font-weight:600;color:#344054;text-align:right;flex-shrink:0;">${esc(st.shortLabel)}</div>
              <div class="f-bar" style="width:${st.pxW}px;min-width:0;padding:0 7px;font-size:10.5px;margin:0;flex-shrink:0;background:${i===0?'var(--navy)':st.good?'#1e5c45':'var(--red)'};">${esc(st.barText)}</div>
              <div style="flex:1;min-width:0;font-size:10.8px;line-height:1.3;color:#475467;">${st.rateHtml}</div>
            </div>`).join('')}
          <div class="compliance-box" style="margin-top:6px;padding:4px 7px;font-size:10.5px;line-height:1.4;">${esc(DATA.funnelBottomNote)}</div>
        </div>
        ${DATA.profileFunnels.map(f => `
          <div class="flat-panel">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;margin-bottom:2px;">
              <span style="font-size:12.5px;font-weight:700;color:#344054;">${esc(f.title)} ${tipIcoHtml(f.tip)}</span>
            </div>
            <div class="sub-note" style="font-size:10.5px;margin-bottom:8px;">${esc(f.sub)} · 占比</div>
            ${f.rows.map((r, i) => {
              const w = Math.max(4, Math.round(r.val / Math.max(1, ...f.rows.map(x => x.val || 0)) * 100));
              const color = r.dim ? '#b8c2cf' : (i === 0 ? '#1d3b5a' : '#5b87b5');
              return `<div class="pf-row">
                <div class="pf-name">${esc(r.name)}</div>
                <div class="pf-track"><div class="pf-fill" style="width:${w}%;background:${color};"></div></div>
                <div class="pf-pct">${esc(r.pct)}</div>
              </div>`;
            }).join('')}
            <div class="sub-note" style="font-size:10.5px;margin-top:6px;line-height:1.4;">${esc(f.note)}</div>
          </div>`).join('')}
      </div>
    </div>

    <div class="ov-sec" id="d-curve">
      <div class="ov-sec-head">
        <div class="ov-sec-title">直播曲线（在线人数、评论数、小风车点击数、留资数）</div>
        <span class="sub-note">1 主图 + 3 同时间轴小图 · 悬停主图读每分钟值 · 点彩色事件签跳逐字稿</span>
      </div>
      <div class="chart-wrap" id="online-chart-wrap">
        ${buildOnlineChartSvg()}
        <div id="curve-hover-tip"></div>
      </div>
      <div class="mini-chart-grid">
        <div class="mini-chart-box">
          <div class="mini-chart-title"><span>评论数（每分钟评论量）</span><span class="sub-note">${esc(DATA.curveMeta.cmNote)}</span></div>
          ${buildMiniBarSvg('cm', '#1d3b5a', DATA.curveMeta.cmMaxY, '次')}
        </div>
        <div class="mini-chart-box">
          <div class="mini-chart-title"><span>小风车点击数</span><span class="sub-note">${esc(DATA.curveMeta.wmNote)}</span></div>
          ${buildMiniBarSvg('wm', '#b54708', DATA.curveMeta.wmMaxY, '次')}
        </div>
        <div class="mini-chart-box">
          <div class="mini-chart-title"><span>留资数（全场景线索人数）</span><span class="sub-note">${esc(DATA.curveMeta.clNote)}</span></div>
          ${buildMiniBarSvg('cl', '#067647', DATA.curveMeta.clMaxY, '人')}
        </div>
      </div>
      <div class="sub-note" style="margin-top:8px;">${esc(DATA.curveMeta.readNote)}</div>
    </div>

    <div class="ov-sec" id="d-cmt">
      <div class="ov-sec-head">
        <div class="ov-sec-title">评论内容分析</div>
        <span class="sub-note">观众匿名编号为 ${esc(DATA.cmtMeta.rangeLabel)}（共 ${DATA.cmtMeta.audienceUsers} 人）· 下方评论记录仅展示观众发言</span>
      </div>
      <div class="cmt-stat-row">
        ${DATA.cmtStats.map(s => `<div class="cmt-stat"><div class="cmt-stat-v${s.bad ? ' bad' : ''}">${esc(s.v)}</div><div class="cmt-stat-n">${esc(s.n)}</div></div>`).join('')}
      </div>
      <div class="cmt-analysis-grid">
        <div class="table-wrap"><table class="tl-table">
          <thead><tr><th style="width:130px;">评论主题</th><th style="width:58px;">条数</th><th style="width:135px;">涉及观众</th><th>主播口播与官方书面回应结果</th></tr></thead>
          <tbody>${DATA.commentTopics.map(t => `<tr>
            <td><b>${esc(t.topic)}</b><div style="margin-top:3px;"><span class="badge ${t.tag==='回应较好'?'badge-green':t.tag==='部分回应'?'badge-amber':'badge-red'}">${esc(t.tag)}</span></div></td>
            <td style="font-weight:700;">${t.count}</td>
            <td>${esc(t.who)}</td>
            <td>${esc(t.replyStatus)}</td>
          </tr>`).join('')}</tbody>
        </table></div>
        <div class="card" style="padding:10px 12px;">
          <div style="font-size:12.5px;font-weight:700;margin-bottom:8px;">发言用户集中度（谁在说）</div>
          ${DATA.userRank.map(u => `<div class="ubar-row" style="margin-bottom:6px;">
            <div class="ubar-top" style="font-size:11.5px;"><b>${esc(u.nick)} · ${u.count} 条（${Number(u.pct).toFixed(1)}%）</b></div>
            <div class="ubar"><div class="ubar-in" style="width:${u.barPct}%;${u.hot?'background:var(--red);':''}"></div></div>
            <div style="font-size:11px;color:#667085;margin-top:1px;">${esc(u.focus)}</div>
          </div>`).join('')}
        </div>
      </div>
      <div id="cmt-table-area">${buildCommentsHtml()}</div>
    </div>

    <div class="ov-sec" id="d-tl">
      <div class="ov-sec-head">
        <div class="ov-sec-title">话术对照表（关键时间点与话术对照）</div>
        <span class="sub-note">每页 4 条</span>
      </div>
      <div id="tl-table-area">${buildCurveEventsTableHtml()}</div>
    </div>

    <div class="ov-sec" id="d-review" style="border:1.5px solid var(--navy-border);">
      <div class="ov-sec-head">
        <div class="ov-sec-title" style="font-size:15.5px;">数据复盘结论（新媒体视角完整复盘）</div>
        <button class="btn btn-sm btn-primary" id="copy-dr-btn" onclick="copyDataReview()">复制数据复盘文字版（可发群）</button>
      </div>
      <div class="dr-list">
        ${DATA.dataReview.map((d, i) => `<div class="dr-item">
          <div class="dr-title">${String(i+1).padStart(2,'0')}｜${esc(d.title)}</div>
          <div class="dr-line"><b>数据事实</b>　${esc(d.facts)}</div>
          <div class="dr-line"><b>复盘解读</b>　${esc(d.analysis)}</div>
          <div class="dr-next"><b>下场怎么验证</b>　${esc(d.next)}</div>
        </div>`).join('')}
      </div>
      <div class="sub-note" style="margin-top:10px;">归因纪律：单个指标波动不能证明话术有效或无效。以上解读中涉及因果的部分均标注了投流结构、时段等混杂因素，只把“时间上前后相继/相关”作为线索，需下场对照验证。</div>
    </div>`;
}

function copyDataReview() {
  const lines = [
    `【直播数据复盘】${DATA.meta.store} ${DATA.meta.date} ${DATA.meta.timeRange}`,
    `主题：${DATA.meta.roomTitle}｜消耗 ${DATA.kpiRow1[1].value}｜场观 ${DATA.kpiRow1[0].value}｜线索 ${DATA.kpiRow1[3].value}${DATA.copyLeadNote || '' }｜CPL ${DATA.kpiRow1[4].value}`,
    DATA.kpiRow2.map(k => `${k.name} ${k.value}（参考${k.std}）`).join('｜'),
    ''
  ];
  DATA.dataReview.forEach((d, i) => {
    lines.push(`${i+1}. ${d.title}`);
    lines.push(`   数据：${d.facts}`);
    lines.push(`   解读：${d.analysis}`);
    lines.push(`   验证：${d.next}`);
    lines.push('');
  });
  const txt = lines.join('\n');
  const done = () => {
    const b = document.getElementById('copy-dr-btn');
    if (b) { const old = b.textContent; b.textContent = '已复制，可直接粘贴发群'; setTimeout(() => b.textContent = old, 2200); }
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(txt).then(done).catch(() => fallbackCopy(txt, done));
  } else fallbackCopy(txt, done);
}
function fallbackCopy(txt, cb) {
  try {
    const ta = document.createElement('textarea');
    ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    cb();
  } catch (e) { console.warn('copy unavailable', e); }
}

function renderOverlay(resetScroll) {
  const body = document.getElementById('ov-body');
  const prevScroll = body.scrollTop;
  const bData = document.getElementById('ov-btn-data'), bSeg = document.getElementById('ov-btn-seg');
  bData.className = state.ovTab === 'data' ? 'btn btn-primary' : 'btn';
  bSeg.className = state.ovTab === 'seg' ? 'btn btn-primary' : 'btn';
  const box = document.getElementById('ov-content');
  if (state.ovTab === 'data') {
    box.innerHTML = buildDataOverviewHtml();
  } else {
    box.innerHTML = `
      <div class="search-row" id="seg-top-anchor" style="scroll-margin-top:60px;">
        <select onchange="setSegScope(this.value)">
          <option value="all" ${state.segScope==='all'?'selected':''}>看全部 ${DATA.segments.length} 个语义段（覆盖全场）</option>
          <option value="marked" ${state.segScope==='marked'?'selected':''}>只看有卡片关联或风险提示的段落</option>
        </select>
        <input type="text" id="seg-search-input" placeholder="搜索逐字稿关键词（例如：报价、优惠、置换、续航、配置）" value="${esc(state.segQuery)}" oninput="onSegQueryInput(this.value)">
        ${state.segQuery ? `<button class="btn btn-sm" onclick="state.segQuery='';state.segPage=1;renderOverlay(false);">清空搜索</button>` : ''}
      </div>
      <div class="sub-note" style="margin-bottom:10px;">逐字稿为本地语音识别原文（保留同音错字，疑点标 [待核验]），按主题切成 ${DATA.segments.length} 段（${esc(DATA.segMeta.durDesc)}），每页 4 段。</div>
      <div id="seg-list-area">${buildSegListHtml()}</div>`;
  }
  body.scrollTop = resetScroll ? 0 : prevScroll;
}

function refreshTlArea() {
  const area = document.getElementById('tl-table-area');
  if (area) area.innerHTML = buildCurveEventsTableHtml();
  else renderOverlay(false);
}

/* ---------- Tooltip 批注 ---------- */
const tipFloat = document.getElementById('tip-float');
let tipTimer = null, activeTipEl = null;
function showTip(el) {
  clearTimeout(tipTimer);
  activeTipEl = el;
  tipFloat.textContent = el.getAttribute('data-tip');
  tipFloat.style.display = 'block';
  const r = el.getBoundingClientRect();
  const fw = tipFloat.offsetWidth, fh = tipFloat.offsetHeight;
  let left = r.left + r.width/2 - fw/2;
  left = Math.max(10, Math.min(window.innerWidth - fw - 10, left));
  let top = r.bottom + 8;
  if (top + fh > window.innerHeight - 10) top = r.top - fh - 8;
  tipFloat.style.left = left + 'px';
  tipFloat.style.top = Math.max(8, top) + 'px';
}
function hideTipSoon() {
  clearTimeout(tipTimer);
  tipTimer = setTimeout(() => { tipFloat.style.display = 'none'; activeTipEl = null; }, 140);
}
document.addEventListener('mouseover', e => {
  const el = e.target.closest('[data-tip]');
  if (el) showTip(el);
  else if (e.target === tipFloat || tipFloat.contains(e.target)) { clearTimeout(tipTimer); }
});
document.addEventListener('mouseout', e => {
  const el = e.target.closest('[data-tip]');
  if (el && (!e.relatedTarget || (!el.contains(e.relatedTarget) && e.relatedTarget !== tipFloat))) hideTipSoon();
  if (e.target === tipFloat && (!e.relatedTarget || !tipFloat.contains(e.relatedTarget))) hideTipSoon();
});
document.addEventListener('click', e => {
  const el = e.target.closest('.tip-ico');
  if (el) { showTip(el); return; }
  if (e.target !== tipFloat && !tipFloat.contains(e.target)) tipFloat.style.display = 'none';
});
window.addEventListener('scroll', () => { clearTimeout(tipTimer); tipFloat.style.display = 'none'; }, true);
document.getElementById('ov-body').addEventListener('scroll', () => { clearTimeout(tipTimer); tipFloat.style.display = 'none'; });
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (document.getElementById('ov-result').classList.contains('open')) closeResultOverlay();
  else if (state.ovOpen) closeOverlay();
});

renderHeader();
renderKpis();
renderScores();
renderSummary();
renderCompliance();
renderModTabs();
renderModContent();
renderLearning();
renderEvidence();
</script>
</body>
</html>
