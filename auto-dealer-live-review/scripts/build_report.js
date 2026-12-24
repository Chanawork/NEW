#!/usr/bin/env node
'use strict';
/**
 * 用冻结的固定模板（assets/template/part1.html + part2.js）与 review_data.json 拼出单文件 HTML。
 * 不修改模板 CSS、字体、颜色变量与布局结构；内嵌 JSON 转义 < 防止 </script> 截断。
 * 用法：
 *   node scripts/build_report.js --dir=<caseDir> [--data=<review_data.json>] [--out=<目标HTML路径>] [--workspace=<目录>]
 */
const fs = require('fs');
const path = require('path');
const c = require('./lib/common');

function main() {
  const args = c.parseArgs(process.argv.slice(2));
  const caseDir = path.resolve(args.dir || args._[0] || process.cwd());
  const dataPath = path.resolve(args.data || path.join(caseDir, 'review_data.json'));
  if (!fs.existsSync(dataPath)) throw new Error('找不到 review_data.json：' + dataPath + '（请先运行 prepare_data.js）');
  const data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
  delete data.actions; // 旧版整改行动字段彻底废弃

  const p1Path = path.join(c.SKILL_ROOT, 'assets', 'template', 'part1.html');
  const p2Path = path.join(c.SKILL_ROOT, 'assets', 'template', 'part2.js');
  const part1 = fs.readFileSync(p1Path, 'utf8');
  const part2 = fs.readFileSync(p2Path, 'utf8');
  if (!part2.includes('__DATA__')) throw new Error('模板 part2.js 缺少 __DATA__ 占位符');

  const jsonStr = JSON.stringify(data).replace(/</g, '\\u003c');
  const bodyJs = part2.replace('__DATA__', () => jsonStr);
  const html = part1 + bodyJs;

  // 构建前静态红线检查：内嵌数据不能带未脱敏手机号或后端内部字段名
  if (/1[3-9]\d{9}/.test(jsonStr)) throw new Error('组装数据中仍包含 11 位手机号，已拦截输出，请检查脱敏规则。');
  if (/"open_id"\s*:|"room_id"\s*:|"verifiedRaw"\s*:|"rawNick"\s*:/.test(jsonStr)) {
    throw new Error('组装数据中仍包含 open_id / room_id / verifiedRaw / rawNick 字段，已拦截输出。');
  }

  const ws = path.resolve(args.workspace || process.cwd());
  const store = c.safeFileName((data.meta && data.meta.store) || '门店账号');
  const dateStr = (data.meta && data.meta.date) || '';
  const hm = String((data.meta && data.meta.timeRange) || '').slice(0, 5).replace(':', '');
  const defaultName = `${store}_${dateStr}${hm ? '_' + hm : ''}_直播话术复盘.html`;
  const outPath = path.resolve(args.out || path.join(ws, defaultName));
  c.ensureDir(path.dirname(outPath));
  fs.writeFileSync(outPath, html, 'utf8');
  console.log(JSON.stringify({ ok: true, out: outPath, bytes: Buffer.byteLength(html, 'utf8') }, null, 2));
}

try { main(); } catch (e) { console.error('build_report 失败：' + e.message); process.exit(1); }
