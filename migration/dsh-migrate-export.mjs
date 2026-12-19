#!/usr/bin/env node
// DeepHand 数据迁移 · 旧客户端导出（2026-12-18）
//
// 在旧 App（如 com.dsh.android）的会话里运行（work 模式 / 能跑 bash 的环境）：
//   node /storage/emulated/0/DSH/dsh-migrate-export.mjs
//
// 输出到 /storage/emulated/0/DeepHand-Migration/：
//   dsh-migration-<时间>.tar.gz   一个包：~/.dsh（除 cache / node_modules / sessions-quarantine）+ home 下的工作区目录
//   dsh-migration-<时间>.json     清单：oldHome（旧 App 私有 HOME 路径）、包含项、sha256
//
// 选项：
//   --out <目录>         输出目录（默认 /storage/emulated/0/DeepHand-Migration）
//   --no-attachments     不打包附件（包体积小很多）
//
// 说明：新 App 读不到旧 App 的私有目录（Android 限制），所以要现在这里打包到共享存储，
//      再在 DeepHand 的会话里跑 dsh-migrate-import.mjs。

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const HOME = process.env.HOME;
const DSH = path.join(HOME, '.dsh');
const argv = process.argv.slice(2);
const has = (p) => { try { return fs.existsSync(p); } catch { return false; } };
const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : null; };
const outDir = opt('--out') || '/storage/emulated/0/DeepHand-Migration';
const noAttachments = argv.includes('--no-attachments');

if (!HOME || !has(DSH)) { console.error('找不到 ~/.dsh，请在旧客户端里运行'); process.exit(1); }
fs.mkdirSync(outDir, { recursive: true });

// 当前注册的工作区里，落在 HOME 下的目录（1 / .dsh-chat / 测试项目 等）
const wsDirs = [];
try {
  const ws = JSON.parse(fs.readFileSync(path.join(DSH, 'storages/workspace.json'), 'utf8'));
  for (const w of Object.values(ws.tables.workspaces)) {
    const p = String(w.path || '');
    if (p.startsWith(HOME + '/')) {
      const rel = p.slice(HOME.length + 1);
      if (rel && rel !== '.dsh' && rel !== '.dsh/' && has(p) && !wsDirs.includes(rel)) wsDirs.push(rel);
    }
  }
} catch { console.error('警告：读不到 workspace.json，只打包 ~/.dsh'); }

const items = ['.dsh', ...wsDirs];
const stamp = new Date().toLocaleString('sv-SE').replace(/[: ]/g, '-').slice(0, 16);
const tarName = `dsh-migration-${stamp}.tar.gz`;
const tarPath = path.join(outDir, tarName);

const exclude = ['--exclude=.dsh/cache', '--exclude=.dsh/profiles/web/node_modules', '--exclude=.dsh/sessions-quarantine'];
if (noAttachments) exclude.push('--exclude=.dsh/attachments');

console.log('导出 HOME：' + HOME);
console.log('打包：' + items.join(' '));
console.log('输出：' + tarPath);
execFileSync('tar', ['czf', tarPath, '-C', HOME, ...exclude, ...items], { stdio: 'inherit' });

// 清单
const size = fs.statSync(tarPath).size;
const hash = crypto.createHash('sha256');
await new Promise((resolve, reject) => {
  const s = fs.createReadStream(tarPath);
  s.on('data', (d) => hash.update(d));
  s.on('end', resolve);
  s.on('error', reject);
});
const manifest = {
  format: 'dsh-migrate/1',
  createdAt: new Date().toISOString(),
  oldHome: HOME,
  oldPackage: path.basename(path.dirname(path.dirname(HOME))),
  tar: tarName,
  size,
  sha256: hash.digest('hex'),
  items,
  attachments: !noAttachments,
};
const manPath = tarPath.replace(/\.tar\.gz$/, '.json');
fs.writeFileSync(manPath, JSON.stringify(manifest, null, 2));
console.log('清单：' + manPath);
console.log('sha256：' + manifest.sha256);
console.log('');
console.log('下一步：装好 DeepHand 并启动一次，在 DeepHand 的会话里运行：');
console.log('  node /storage/emulated/0/DSH/dsh-migrate-import.mjs ' + tarPath);
