'use strict';
/**
 * auto-dealer-live-review 公共工具（自包含，不读取/不保存 Cookie，不限定任何品牌或门店）
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const { spawn } = require('child_process');

const SKILL_ROOT = path.resolve(__dirname, '..', '..');
const TZ_OFFSET_MS = 8 * 3600 * 1000;
const pad2 = n => String(n).padStart(2, '0');

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq > 0) out[a.slice(2, eq)] = a.slice(eq + 1);
      else {
        const next = argv[i + 1];
        if (next === undefined || next.startsWith('--')) out[a.slice(2)] = true;
        else { out[a.slice(2)] = next; i++; }
      }
    } else out._.push(a);
  }
  return out;
}
function ensureDir(p) { fs.mkdirSync(p, { recursive: true }); return p; }
function readJSON(p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }
function writeJSON(p, obj, pretty) { ensureDir(path.dirname(p)); fs.writeFileSync(p, JSON.stringify(obj, null, pretty === false ? 0 : 2), 'utf8'); }
function readText(p) { return fs.readFileSync(p, 'utf8'); }
function writeText(p, t) { ensureDir(path.dirname(p)); fs.writeFileSync(p, t, 'utf8'); }

function bjDate(tsSec) { return new Date(Number(tsSec) * 1000 + TZ_OFFSET_MS); }
function tsToBJ(tsSec) {
  const b = bjDate(tsSec);
  return `${b.getUTCFullYear()}-${pad2(b.getUTCMonth() + 1)}-${pad2(b.getUTCDate())} ${pad2(b.getUTCHours())}:${pad2(b.getUTCMinutes())}:${pad2(b.getUTCSeconds())}`;
}
function tsToHM(tsSec) { const s = tsToBJ(tsSec); return s.slice(11, 16); }
function tsToHMS(tsSec) { const s = tsToBJ(tsSec); return s.slice(11, 19); }
function tsToYMD(tsSec) { const s = tsToBJ(tsSec); return s.slice(0, 10); }
function parseBjDateTime(s) {
  s = String(s || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) s += ' 00:00:00';
  const iso = s.replace(' ', 'T') + (/[zZ]$|[+-]\d\d:?\d\d$/.test(s) ? '' : '+08:00');
  const t = Date.parse(iso);
  return isNaN(t) ? null : Math.floor(t / 1000);
}
function mmss(sec) { sec = Math.max(0, Math.floor(sec)); return pad2(Math.floor(sec / 60)) + ':' + pad2(sec % 60); }
function hms(sec) { sec = Math.max(0, Math.round(sec)); const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60; return h > 0 ? `${h} 小时 ${m} 分 ${s} 秒` : (m > 0 ? `${m} 分 ${s} 秒` : `${s} 秒`); }
function safeFileName(s) { return String(s || '门店').replace(/[\\/:*?"<>|\r\n]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 60); }

/* 字母标签：1->A ... 26->Z 27->AA */
function colLetter(n) {
  let s = ''; n = Number(n);
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
  return s;
}
function audienceLabel(n) { return '观众 ' + colLetter(n); }

function maskPhoneInText(t) { return String(t == null ? '' : t).replace(/(?<!\d)1[3-9]\d{9}(?!\d)/g, '手机号已隐去'); }

function chromeCandidates() {
  return [
    process.env.CHROME_PATH || '',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe') : '',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium-browser'
  ].filter(Boolean).filter(p => { try { return fs.existsSync(p); } catch (e) { return false; } });
}

function loadPlaywright(ws) {
  const candidates = [
    process.env.PLAYWRIGHT_CORE_PATH || '',
    path.join(SKILL_ROOT, 'vendor', 'playwright-core'),
    path.join(SKILL_ROOT, 'node_modules', 'playwright-core'),
    ws ? path.join(ws, 'node_modules', 'playwright-core') : '',
    path.resolve(SKILL_ROOT, '..', 'autoengine-live-review', 'vendor', 'playwright-core')
  ].filter(Boolean);
  for (const c of candidates) {
    try { if (fs.existsSync(c)) return require(c); } catch (e) {}
  }
  for (const m of ['playwright-core', 'playwright']) {
    try { return require(m); } catch (e) {}
  }
  throw new Error('未找到 playwright-core。请在 Skill 目录执行一次：node "' + path.join(SKILL_ROOT, 'scripts', 'setup_deps.js') + '"（会自动用 npm 安装 playwright-core，不下载浏览器）。');
}

function httpGet(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, res => {
      let d = ''; res.on('data', x => d += x); res.on('end', () => resolve({ status: res.statusCode, body: d }));
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs || 2000, () => req.destroy(new Error('timeout')));
  });
}
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
async function cdpAlive(port) {
  try { const r = await httpGet('http://127.0.0.1:' + port + '/json/version', 1500); return r.status === 200; } catch (e) { return false; }
}
function defaultProfileDir(ws) {
  return path.join(ws || process.cwd(), '.tmp', 'dealer-live-review', 'chrome-profile');
}
async function ensureChrome({ port, profile, headless }) {
  port = Number(port) || 9334;
  profile = profile || defaultProfileDir();
  if (await cdpAlive(port)) return 'running';
  const exes = chromeCandidates();
  if (!exes.length) throw new Error('未找到 Chrome 或 Edge 可执行文件，请安装 Chrome 或设置环境变量 CHROME_PATH');
  ensureDir(profile);
  const a = ['--user-data-dir=' + profile, '--remote-debugging-port=' + port, '--remote-allow-origins=*',
    '--no-first-run', '--no-default-browser-check', '--disable-sync', '--window-size=1440,900', 'about:blank'];
  if (headless) a.splice(a.length - 1, 0, '--headless=new');
  const child = spawn(exes[0], a, { detached: true, stdio: 'ignore', windowsHide: false });
  child.unref();
  for (let i = 0; i < 40; i++) { await sleep(1000); if (await cdpAlive(port)) return 'launched'; }
  throw new Error('浏览器启动超时（端口 ' + port + '）。如果该配置目录已被一个未开调试端口的 Chrome 占用，请先关闭那个窗口或换 --profile 目录。');
}

/**
 * 连接懂车云店登录态浏览器。绝不调用 browser.close()（那会关闭用户浏览器），
 * 结束时只关闭本脚本新建的页面并退出 Node 进程，让 CDP 连接自然断开。
 */
async function connectBackend(args) {
  const ws = path.resolve((args && args.workspace) || process.cwd());
  const port = Number((args && args.port) || 9334);
  const profile = (args && args.profile) || defaultProfileDir(ws);
  const chromeState = await ensureChrome({ port, profile });
  const { chromium } = loadPlaywright(ws);
  const browser = await chromium.connectOverCDP('http://127.0.0.1:' + port);
  const ctx = browser.contexts()[0];
  let page = ctx.pages().find(p => /autoengine\.com/.test(p.url()));
  let createdPage = false;
  if (!page) { page = await ctx.newPage(); createdPage = true; }
  const LIVE_DATA_URL = 'https://www.autoengine.com/jdc/industry/live/data';
  if (!/autoengine\.com\/jdc\//.test(page.url())) {
    await page.goto(LIVE_DATA_URL, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
    await sleep(3000);
  }
  async function checkLogin() {
    return await page.evaluate(async () => {
      try {
        const r = await fetch('/motor/dealer/jdc_saas/matrix_rank/account/member/list', { credentials: 'include' });
        const j = await r.json();
        return { ok: j && j.status === 0 && !!(j.data && Array.isArray(j.data.members)), status: j && j.status, url: location.href };
      } catch (e) { return { ok: false, error: String(e), url: location.href }; }
    }).catch(e => ({ ok: false, error: String(e) }));
  }
  let login = await checkLogin();
  if (!login.ok) {
    await page.goto('https://www.autoengine.com/jdc/cps/home', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
    await sleep(2500);
    await page.bringToFront().catch(() => {});
    login = await checkLogin();
  }
  return { browser, ctx, page, createdPage, chromeState, port, profile, loggedIn: login.ok, loginInfo: login };
}

async function finishBackend(conn, code) {
  try { if (conn && conn.createdPage && conn.page) await conn.page.close(); } catch (e) {}
  // 不调用 browser.close()，避免关闭用户 Chrome；直接退出进程断开 WebSocket。
  process.exit(code || 0);
}

function toNum(v, fallback) {
  if (v === null || v === undefined || v === '') return fallback === undefined ? null : fallback;
  const n = parseFloat(String(v).replace(/[^0-9.\-]/g, ''));
  return isNaN(n) ? (fallback === undefined ? null : fallback) : n;
}
function fmtInt(n) {
  if (n === null || n === undefined || isNaN(Number(n))) return '—';
  return Math.round(Number(n)).toLocaleString('en-US');
}
function pct1(n) { return n == null || isNaN(Number(n)) ? '—' : Number(n).toFixed(1) + '%'; }

module.exports = {
  SKILL_ROOT, TZ_OFFSET_MS, parseArgs, ensureDir, readJSON, writeJSON, readText, writeText,
  bjDate, tsToBJ, tsToHM, tsToHMS, tsToYMD, parseBjDateTime, mmss, hms, safeFileName,
  colLetter, audienceLabel, maskPhoneInText, chromeCandidates, loadPlaywright,
  httpGet, sleep, cdpAlive, defaultProfileDir, ensureChrome, connectBackend, finishBackend,
  toNum, fmtInt, pct1
};
