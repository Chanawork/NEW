#!/usr/bin/env node
'use strict';
/**
 * 自动定位/准备本地离线转写环境并执行回放转写。
 * 不读取 Cookie，不上传音频。优先复用已有可用 Python，没有时自动在 ~/.workbuddy/cache/dealer-live-asr-venv 建独立环境。
 * 用法：
 *   node scripts/run_asr.js --dir=<caseDir 含 detail.json> [--out=<transcript.txt>] [--step=20] [--model-dir=<dir>] [--force]
 *   node scripts/run_asr.js --setup-only
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');
const c = require('./lib/common');
const args = c.parseArgs(process.argv.slice(2));

function run(cmd, argv, opts) {
  return spawnSync(cmd, argv, Object.assign({ encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }, opts || {}));
}
function hasDeps(py) {
  if (!py) return false;
  const r = run(py, ['-c', 'import sherpa_onnx, numpy, imageio_ffmpeg']);
  return !r.error && r.status === 0;
}
function venvPythonPath(venvDir) {
  return process.platform === 'win32' ? path.join(venvDir, 'Scripts', 'python.exe') : path.join(venvDir, 'bin', 'python');
}

function ensurePythonEnv() {
  const home = os.homedir();
  const cacheVenv = path.join(home, '.workbuddy', 'cache', 'dealer-live-asr-venv');
  const candidates = [
    process.env.ASR_PYTHON || '',
    path.join(home, '.workbuddy', 'binaries', 'python', 'envs', 'default', process.platform === 'win32' ? 'Scripts' : 'bin', process.platform === 'win32' ? 'python.exe' : 'python'),
    venvPythonPath(cacheVenv),
    'python', 'python3'
  ].filter(Boolean);
  for (const py of candidates) { if (hasDeps(py)) return { py, reused: true }; }

  console.error('[asr-env] 未找到已装好 sherpa-onnx 的 Python，开始自动准备独立转写环境：' + cacheVenv);
  const uv = run('uv', ['--version']).status === 0 ? 'uv' : null;
  const sysPy = run('python', ['--version']).status === 0 ? 'python' : 'python3';
  if (uv) {
    if (!fs.existsSync(venvPythonPath(cacheVenv))) run('uv', ['venv', cacheVenv, '--python', sysPy]);
    const r = run('uv', ['pip', 'install', '--python', venvPythonPath(cacheVenv), 'sherpa-onnx', 'numpy', 'imageio-ffmpeg'], { stdio: 'inherit' });
    if (r.status !== 0 || !hasDeps(venvPythonPath(cacheVenv))) throw new Error('使用 uv 安装转写依赖失败，请检查网络后重试或手动 pip install sherpa-onnx numpy imageio-ffmpeg');
  } else {
    if (!fs.existsSync(venvPythonPath(cacheVenv))) {
      const r = run(sysPy, ['-m', 'venv', cacheVenv], { stdio: 'inherit' });
      if (r.status !== 0) throw new Error('创建 Python venv 失败');
    }
    const vp = venvPythonPath(cacheVenv);
    const r = run(vp, ['-m', 'pip', 'install', 'sherpa-onnx', 'numpy', 'imageio-ffmpeg'], { stdio: 'inherit' });
    if (r.status !== 0 || !hasDeps(vp)) throw new Error('pip 安装 sherpa-onnx 失败，请手动安装或设置环境变量 ASR_PYTHON 指向已装好依赖的 Python');
  }
  return { py: venvPythonPath(cacheVenv), reused: false };
}

(function main() {
  const env = ensurePythonEnv();
  const setupArgs = [path.join(__dirname, 'setup_asr.py')];
  if (args['model-dir']) setupArgs.push('--model-dir=' + args['model-dir']);
  const sr = run(env.py, setupArgs, { stdio: 'inherit' });
  if (sr.status !== 0) process.exit(sr.status || 1);

  if (args['setup-only']) { console.log('离线转写环境就绪：' + env.py); process.exit(0); }

  const caseDir = args.dir ? path.resolve(args.dir) : null;
  let detail = {};
  if (caseDir) {
    const djPath = path.join(caseDir, 'detail.json');
    if (!fs.existsSync(djPath)) { console.error('缺少 detail.json：' + djPath); process.exit(1); }
    detail = c.readJSON(djPath);
  }
  const out = path.resolve(args.out || (caseDir ? path.join(caseDir, 'transcript.txt') : ''));
  if (!out) { console.error('请传 --dir 或 --out'); process.exit(1); }
  if (fs.existsSync(out) && !args.force) {
    const cnt = c.readText(out).split(/\r?\n/).filter(Boolean).length;
    if (cnt > 10) { console.log('转写文件已存在（' + cnt + ' 行），直接复用。如需重做加 --force：' + out); process.exit(0); }
  }
  const room = (detail.info && detail.info.data && detail.info.data.room) || {};
  const owner = room.owner_info || {};
  const account = owner.account_name || owner.dy_nickname || '门店';
  const tpyArgs = [path.join(__dirname, 'transcribe.py'), '--out', out, '--step', String(args.step || 20)];
  if (caseDir) tpyArgs.push('--detail-json', path.join(caseDir, 'detail.json'), '--room-id', String(detail.roomId || room.room_id || ''));
  if (args['model-dir']) tpyArgs.push('--model-dir', args['model-dir']);
  if (args['m3u8']) tpyArgs.push('--m3u8', args['m3u8']);
  if (caseDir) tpyArgs.push('--work-dir', path.join(caseDir, 'audio_tmp'));

  const tr = spawnSync(env.py, tpyArgs, { stdio: 'inherit' });
  if (tr.status !== 0) process.exit(tr.status || 1);

  // 同步一份到工作区 转写/ 目录便于查找
  if (caseDir) {
    const ws = path.resolve(args.workspace || process.cwd());
    const ymd = room.start_time ? c.tsToYMD(room.start_time) : '未知日期';
    const hm = room.start_time ? c.tsToHM(room.start_time).replace(':', '') : '0000';
    const pubDir = path.join(ws, '转写');
    c.ensureDir(pubDir);
    const pubFile = path.join(pubDir, `${c.safeFileName(account)}_${ymd}_${hm}.txt`);
    try { fs.copyFileSync(out, pubFile); console.log('已同步逐字稿副本：' + pubFile); } catch (e) { console.error('同步副本失败（不影响主文件）：' + e.message); }
  }
  process.exit(0);
})();
