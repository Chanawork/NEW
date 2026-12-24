#!/usr/bin/env node
'use strict';
/**
 * 安装本 Skill 运行所需的 Node 依赖（playwright-core，纯 JS 不下载浏览器）。
 * 若随包已带 vendor/playwright-core 则无需执行。
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const SKILL_ROOT = path.resolve(__dirname, '..');
const vendor = path.join(SKILL_ROOT, 'vendor', 'playwright-core');
if (fs.existsSync(vendor)) {
  console.log('vendor/playwright-core 已存在，无需安装。');
  process.exit(0);
}
console.log('正在安装 playwright-core 到 Skill 目录...');
const r = spawnSync('npm', ['install', 'playwright-core', '--no-audit', '--no-fund'], { cwd: SKILL_ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
if (r.status !== 0) {
  console.error('安装失败：请确认已安装 Node.js（>=18）并能访问 npm 源，或手动解压包含 vendor/playwright-core 的 Skill zip 包。');
  process.exit(r.status || 1);
}
console.log('playwright-core 安装完成。');
