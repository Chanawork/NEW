'use strict';
/** 证据预处理：字段按 key 映射、评论匿名编号与官方回复脱敏（纯本地计算，不修改原始证据） */
const c = require('./common');

function configMapOf(cfgResp) {
  return (cfgResp && cfgResp.data && cfgResp.data.config_map) || (cfgResp && cfgResp.config_map) || {};
}
function mapByKey(cfgResp, dataMap) {
  const cmap = configMapOf(cfgResp);
  const byKey = {};
  const idToKey = {};
  for (const [id, meta] of Object.entries(cmap)) {
    const key = meta && (meta.key || meta.field);
    if (!key) continue;
    idToKey[id] = key;
    if (dataMap && Object.prototype.hasOwnProperty.call(dataMap, id)) byKey[key] = dataMap[id];
  }
  return { byKey, idToKey, configMap: cmap };
}
function parseMetricNum(v, fallback) {
  if (v === null || v === undefined) return fallback == null ? null : fallback;
  const n = parseFloat(String(v).replace(/,/g, '').replace(/[^0-9.\-]/g, ''));
  return isNaN(n) ? (fallback == null ? null : fallback) : n;
}

function stripMention(text) {
  let s = String(text || '').trim();
  s = s.replace(/^@[\s\S]*?(?=您好)/, '@观众（昵称已隐去）');
  if (s.indexOf('@观众（昵称已隐去）') !== 0 && s.startsWith('@')) {
    s = s.replace(/^@[^\s，,：:]{1,40}/, '@观众（昵称已隐去）');
  }
  return s;
}
function stripMentionBody(text) {
  return String(text || '').replace(/^@[\s\S]*?(?=您好)/, '').replace(/^@[^\s，,：:]{1,40}\s*/, '');
}

function prepareComments(detail, startTs) {
  const room = (detail.info && detail.info.data && detail.info.data.room) || {};
  const owner = room.owner_info || {};
  const sellerIds = new Set([owner.open_id, owner.main_dy_open_id, detail.sellerOpenId].filter(Boolean).map(String));
  const rawList = (detail.comments && detail.comments.data && detail.comments.data.item_list) || [];
  const sorted = rawList.slice().sort((a, b) => (a.event_time - b.event_time) || String(a.msg_id || '').localeCompare(String(b.msg_id || '')));

  const all = sorted.map((m, i) => {
    const isMerchant = sellerIds.has(String(m.open_id || '')) || sellerIds.has(String(m.sender_open_id || ''));
    const ts = Number(m.event_time);
    const relSec = ts - Number(startTs);
    return {
      rawIdx: i + 1,
      _raw: String(m.text_content || ""),
      msgId: String(m.msg_id || ''),
      ts,
      bj: c.tsToHMS(ts),
      bjFull: c.tsToBJ(ts),
      relSec,
      rel: c.mmss(relSec),
      isMerchant,
      openId: m.open_id || '',
      rawNick: String(m.nickname || ''),
      label: isMerchant ? '门店官方账号' : ''
    };
  });
  // 重新按首次出现顺序生成干净的观众 A/B...（上面 map 内已按时间顺序分配，顺序一致）
  const labelByOpenId = new Map();
  let seq = 1;
  for (const item of all) {
    if (item.isMerchant) continue;
    const k = String(item.openId || item.rawNick);
    if (!labelByOpenId.has(k)) labelByOpenId.set(k, c.audienceLabel(seq++));
    item.label = labelByOpenId.get(k);
  }

  // 收集所有真实昵称用于替换残留（长昵称优先），官方回复正文内的 @他人 也一并替换
  const realNicks = [...new Set(sorted.map(x => String(x.nickname || '').trim()).filter(Boolean))].sort((a, b) => Array.from(b).length - Array.from(a).length);
  function maskKnownNicks(text) {
    let t = String(text == null ? '' : text);
    for (const n of realNicks) {
      if (t.includes(n)) t = t.split(n).join('某观众');
    }
    return t;
  }

  for (const item of all) {
    const raw = item._raw;
    if (item.isMerchant) {
      item.text = maskKnownNicks(stripMention(raw.trim()));
    } else {
      item.text = maskKnownNicks(raw);
    }
    item.nick = item.label;
  }

  const audience = all.filter(x => !x.isMerchant).map((x, i) => Object.assign({}, x, { idx: i + 1 }));
  const merchants = all.filter(x => x.isMerchant);
  const bodies = merchants.map(m => stripMentionBody(m._raw).trim());
  const uniqueBodyArr = [...new Set(bodies)];
  const sampleBody = (() => {
    if (!uniqueBodyArr.length) return '';
    const freq = {};
    bodies.forEach(b => { freq[b] = (freq[b] || 0) + 1; });
    return uniqueBodyArr.sort((a, b) => freq[b] - freq[a])[0];
  })();

  const uniqueUsers = new Set(audience.map(a => String(a.openId || a.rawNick))).size;
  return {
    sellerOpenIds: [...sellerIds],
    all, audience, merchants,
    commentSummary: {
      merchantCount: merchants.length,
      uniqueBodyCount: uniqueBodyArr.length,
      sampleReply: sampleBody || '—',
      audienceCount: audience.length,
      audienceUsers: uniqueUsers
    },
    audienceLabelOfKey(key) { return labelByOpenId.get(String(key)); }
  };
}

function buildCurve(detail, startTs) {
  const { byKey, configMap } = mapByKey(detail.trendCfg, {});
  // trend 数据列名映射：优先按 trend/config 的 key 找编号，找不到再用已核实的兜底编号
  const idForKey = (key, fallbackId) => {
    for (const [id, meta] of Object.entries(configMap)) {
      if (meta && meta.key === key) return String(id);
    }
    return String(fallbackId);
  };
  const idOn = idForKey('max_watch_uv_by_minute', 2);
  const idCm = idForKey('comment_count_by_minute', 7);
  const idWm = idForKey('windmill_click_count_by_minute', 10);
  const idCl = idForKey('clue_uv_by_minute', 9);
  const points = (detail.trend && detail.trend.data && detail.trend.data.points) || [];
  const curve = points.map(p => {
    const dm = p.data_map || {};
    return {
      t: c.tsToHM(p.timestamp),
      ts: Number(p.timestamp),
      on: Math.round(parseMetricNum(dm[idOn], 0)),
      cm: Math.round(parseMetricNum(dm[idCm], 0)),
      wm: Math.round(parseMetricNum(dm[idWm], 0)),
      cl: Math.round(parseMetricNum(dm[idCl], 0))
    };
  });
  return { curve, ids: { on: idOn, cm: idCm, wm: idWm, cl: idCl } };
}

function loadTranscriptLines(txt) {
  return String(txt || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).map((line, i) => {
    const m = line.match(/^\[(\d+):(\d+)-(\d+):(\d+)\]\s*([\s\S]*)$/);
    if (!m) throw new Error('转写第 ' + (i + 1) + ' 行格式不符合 [MM:SS-MM:SS] 文本：' + line.slice(0, 60));
    return { no: i + 1, s: (+m[1]) * 60 + (+m[2]), e: (+m[3]) * 60 + (+m[4]), text: m[5] };
  });
}

module.exports = { configMapOf, mapByKey, parseMetricNum, stripMention, stripMentionBody, prepareComments, buildCurve, loadTranscriptLines };
