#!/usr/bin/env node
// DeepHand 数据迁移 · 新客户端导入（2026-12-18）
//
// 在 DeepHand（如 com.deephand.app）的会话里运行（work 模式 / 能跑 bash 的环境）：
//   node /storage/emulated/0/DSH/dsh-migrate-import.mjs <tar 路径> [--dry-run]
//
// 也可以不传 tar：默认找 /storage/emulated/0/DeepHand-Migration/ 下最新的 dsh-migration-*.tar.gz
//
// 做的事：
//   1. 读清单/备份，拿到旧 HOME 路径（oldHome）
//   2. 快照当前 ~/.dsh（可回滚）
//   3. 解包（.dsh + home 下的工作区目录）
//   4. 把旧 HOME 路径改写成当前 HOME：
//        - workspace.json 里的 3 条 path
//        - sessions/<projectKey>/ 分组目录名（projectKey(cwd) 编码）
//        - 每个 session 日志（zstd 多帧）里的 cwd 等路径
//        - session_projcache 里的 cwd
//   5. 合并 workspace.json（保留新 App 自己的 + 旧工作区）
//   6. 清理 session.lock.d（旧进程的锁）
//
// 选项：
//   --dry-run        只打印计划，不写文件
//   --from-home H    清单里没有 oldHome 时手动给旧 HOME
//   --no-verify      跳过 sha256 校验

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const HOME = process.env.HOME;
const DSH = path.join(HOME, '.dsh');
const argv = process.argv.slice(2);
const dryRun = argv.includes('--dry-run');
const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : null; };
const fromHomeArg = opt('--from-home');
const tarArg = argv.find((a) => a.endsWith('.tar.gz'));
const DEFAULT_DIR = '/storage/emulated/0/DeepHand-Migration';
const has = (p) => { try { return fs.existsSync(p); } catch { return false; } };
const log = (...a) => console.log(...a);

// projectKey(cwd)：与运行时 dsh-web-mobile/lib/delete-session.js 同款编码
function projectKey(cwd) {
  if (!cwd) throw new Error('cannot encode an empty project path');
  let readable = '', separatorRun = false;
  for (let i = 0; i < cwd.length; i++) {
    const ch = cwd[i];
    if (ch === '/' || ch === '\\' || ch === ':') {
      if (!separatorRun) readable += '-';
      separatorRun = true;
    } else {
      readable += ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch)
        ? ch : '~' + cwd.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0');
      separatorRun = false;
    }
  }
  return `--${(readable.replace(/^-+/, '') || 'root').slice(0, 251)}--`;
}

const ZMAGIC = [0x28, 0xb5, 0x2f, 0xfd];
function frameOffsets(buf) {
  const offs = [];
  for (let i = 0; i <= buf.length - 4; i++) {
    if (buf[i] === ZMAGIC[0] && buf[i + 1] === ZMAGIC[1] && buf[i + 2] === ZMAGIC[2] && buf[i + 3] === ZMAGIC[3]) offs.push(i);
  }
  return offs;
}

// 重写一个 session 日志里的旧 HOME（逐帧解压 → 替换 → 重压）
function rewriteSessionFile(file, oldHome, newHome) {
  const buf = fs.readFileSync(file);
  const offs = frameOffsets(buf);
  if (!offs.length) return { frames: 0, changed: false };
  const parts = [];
  let changed = false;
  for (let i = 0; i < offs.length; i++) {
    const start = offs[i];
    const end = i + 1 < offs.length ? offs[i + 1] : buf.length;
    let text;
    try { text = zlib.zstdDecompressSync(buf.subarray(start, end)).toString('utf8'); }
    catch { parts.push(buf.subarray(start, end)); continue; }
    if (text.includes(oldHome)) {
      text = text.split(oldHome).join(newHome);
      changed = true;
      parts.push(zlib.zstdCompressSync(Buffer.from(text, 'utf8'), {
        params: { [zlib.constants.ZSTD_c_checksumFlag]: 1 },
      }));
    } else {
      parts.push(buf.subarray(start, end));
    }
  }
  if (changed) fs.writeFileSync(file, Buffer.concat(parts));
  return { frames: offs.length, changed };
}

function sessionCwd(file) {
  try {
    const buf = fs.readFileSync(file);
    const offs = frameOffsets(buf);
    if (!offs.length) return null;
    const text = zlib.zstdDecompressSync(buf.subarray(offs[0], offs[1] || buf.length)).toString('utf8');
    const j = JSON.parse(text.split('\n')[0]);
    return j.cwd || null;
  } catch { return null; }
}

// 找 tar
let tarPath = tarArg;
if (!tarPath) {
  if (!has(DEFAULT_DIR)) { console.error('找不到 ' + DEFAULT_DIR + '，请传入 tar 路径'); process.exit(1); }
  const cands = fs.readdirSync(DEFAULT_DIR).filter((f) => /^dsh-migration-.*\.tar\.gz$/.test(f)).sort();
  if (!cands.length) { console.error(DEFAULT_DIR + ' 里没有 dsh-migration-*.tar.gz'); process.exit(1); }
  tarPath = path.join(DEFAULT_DIR, cands[cands.length - 1]);
}
if (!has(tarPath)) { console.error('找不到：' + tarPath); process.exit(1); }
if (!HOME || !has(DSH)) { console.error('找不到 ~/.dsh，先让 DeepHand 启动一次再跑'); process.exit(1); }

log('导入包：' + tarPath);
log('目标 HOME：' + HOME);
log('模式：' + (dryRun ? 'dry-run（不写文件）' : '实际导入'));
log('');

// oldHome：清单 JSON → 包内 workspace.json → 参数
let oldHome = null;
let manifest = null;
const manPath = tarPath.replace(/\.tar\.gz$/, '.json');
if (has(manPath)) {
  try { manifest = JSON.parse(fs.readFileSync(manPath, 'utf8')); oldHome = manifest.oldHome || null; } catch {}
}
if (!oldHome) {
  try {
    const wsText = execFileSync('tar', ['xzf', tarPath, '-O', '.dsh/storages/workspace.json'], { maxBuffer: 64 * 1024 * 1024 }).toString('utf8');
    const ws = JSON.parse(wsText);
    for (const w of Object.values(ws.tables.workspaces)) {
      const m = String(w.path || '').match(/^(\/data\/user\/\d+\/[^/]+\/files\/home)(\/|$)/);
      if (m) { oldHome = m[1]; break; }
    }
  } catch {}
}
if (!oldHome && fromHomeArg) oldHome = fromHomeArg;
if (!oldHome) { console.error('推断不出旧 HOME，请用 --from-home /data/user/0/<旧包名>/files/home'); process.exit(1); }
log('旧 HOME：' + oldHome + (oldHome === HOME ? '（与当前相同，不改路径）' : ''));

// sha256
if (manifest && !argv.includes('--no-verify') && manifest.sha256) {
  const h = crypto.createHash('sha256');
  await new Promise((res, rej) => {
    const s = fs.createReadStream(tarPath);
    s.on('data', (d) => h.update(d));
    s.on('end', res);
    s.on('error', rej);
  });
  const got = h.digest('hex');
  if (got !== manifest.sha256) { console.error('sha256 不一致，包可能损坏'); process.exit(1); }
  log('sha256 校验通过');
}

if (dryRun) {
  log('将要：解包到 ' + HOME + '，按上面 oldHome → 当前 HOME 改写 workspace / sessions / projcache');
  process.exit(0);
}

// 备份当前
const outDir = path.dirname(tarPath);
const stamp = new Date().toLocaleString('sv-SE').replace(/[: ]/g, '-');
const snap = path.join(outDir, 'pre-import-' + stamp + '.tar.gz');
const snapItems = ['.dsh/memory', '.dsh/sessions', '.dsh/storages', '.dsh/persona-cards.json', '.dsh/profiles/web/cordis.patch.yml']
  .filter((p) => has(path.join(HOME, p)));
if (snapItems.length) {
  log('1. 快照当前状态 → ' + snap);
  execFileSync('tar', ['czf', snap, '-C', HOME, ...snapItems], { stdio: 'inherit' });
} else {
  log('1. 当前没有可快照的内容，跳过');
}

// 当前 workspace.json（解包前读）
let curWs = null;
try { curWs = JSON.parse(fs.readFileSync(path.join(DSH, 'storages/workspace.json'), 'utf8')); } catch {}

// 解包
log('2. 解包');
execFileSync('tar', ['xzf', tarPath, '-C', HOME], { stdio: 'inherit' });

// 改写 workspace.json
log('3. 改写路径');
let oldWs = null;
try { oldWs = JSON.parse(fs.readFileSync(path.join(DSH, 'storages/workspace.json'), 'utf8')); } catch {}
if (oldWs && oldHome !== HOME) {
  for (const w of Object.values(oldWs.tables.workspaces)) {
    if (String(w.path).startsWith(oldHome)) w.path = HOME + w.path.slice(oldHome.length);
  }
}

// 改写 sessions：先移动分组目录，再改内容
const sroot = path.join(DSH, 'sessions');
let movedGroups = 0, sessionFiles = 0, changedFiles = 0, locksRemoved = 0;
if (has(sroot)) {
  for (const g of fs.readdirSync(sroot, { withFileTypes: true })) {
    if (!g.isDirectory()) continue;
    const gdir = path.join(sroot, g.name);
    for (const s of fs.readdirSync(gdir, { withFileTypes: true })) {
      if (!s.isDirectory()) continue;
      const sdir = path.join(gdir, s.name);
      const f = path.join(sdir, 'session.v4.jsonl.zstd');
      if (!has(f)) continue;
      sessionFiles++;
      const r = rewriteSessionFile(f, oldHome, HOME);
      if (r.changed) changedFiles++;
      const lock = path.join(sdir, 'session.lock.d');
      if (has(lock)) { fs.rmSync(lock, { recursive: true, force: true }); locksRemoved++; }
      const cwd = sessionCwd(f);
      if (cwd) {
        const ng = projectKey(cwd);
        if (ng !== g.name) {
          const dst = path.join(sroot, ng, s.name);
          fs.mkdirSync(path.dirname(dst), { recursive: true });
          if (!has(dst)) fs.renameSync(sdir, dst);
          movedGroups++;
        }
      }
    }
  }
  // 清掉搬空的旧分组目录
  for (const g of fs.readdirSync(sroot, { withFileTypes: true })) {
    if (!g.isDirectory()) continue;
    const gdir = path.join(sroot, g.name);
    try { if (fs.readdirSync(gdir).length === 0) fs.rmdirSync(gdir); } catch {}
  }
}

// 改写 projcache
let cacheFiles = 0, cacheChanged = 0;
const cdir = path.join(DSH, 'storages/session_projcache/sessions');
if (has(cdir) && oldHome !== HOME) {
  for (const f of fs.readdirSync(cdir)) {
    if (!f.endsWith('.json')) continue;
    const p = path.join(cdir, f);
    cacheFiles++;
    const t = fs.readFileSync(p, 'utf8');
    if (t.includes(oldHome)) { fs.writeFileSync(p, t.split(oldHome).join(HOME)); cacheChanged++; }
  }
}

// 合并 workspace.json（保留当前工作区 + 旧工作区）
if (oldWs) {
  const dedupe = (a) => [...new Set(a)];
  if (!curWs) {
    fs.writeFileSync(path.join(DSH, 'storages/workspace.json'), JSON.stringify(oldWs, null, 2));
    log('   新建 workspace.json');
  } else {
    for (const [id, w] of Object.entries(oldWs.tables.workspaces)) {
      const same = Object.values(curWs.tables.workspaces).find((x) => x.path === w.path);
      if (same) same.sessionIds = dedupe([...same.sessionIds, ...w.sessionIds]);
      else {
        curWs.tables.workspaces[id] = w;
        curWs.global.workspaceIds = dedupe([...(curWs.global.workspaceIds || []), id]);
      }
      if (String(w.path).startsWith(HOME) && !has(w.path)) fs.mkdirSync(w.path, { recursive: true });
    }
    curWs.global.archivedSessionIds = dedupe([...(curWs.global.archivedSessionIds || []), ...(oldWs.global.archivedSessionIds || [])]);
    fs.writeFileSync(path.join(DSH, 'storages/workspace.json'), JSON.stringify(curWs, null, 2));
  }
}

log('4. 完成：');
log('   session 文件 ' + sessionFiles + '，改写内容 ' + changedFiles + '，移动分组 ' + movedGroups);
log('   projcache ' + cacheFiles + ' 个，改写 ' + cacheChanged + ' 个；清 lock ' + locksRemoved);
log('');
log('强制停止 App 再打开，检查：');
log('  - 会话列表：旧会话在，标题直接显示');
log('  - 记忆管理页：条目和卡都在');
log('  - 旧工作区（1/、对话、测试项目）能打开');
