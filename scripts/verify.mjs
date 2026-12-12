#!/usr/bin/env node
/**
 * verify.mjs — 产物完整性校验
 *
 * 默认校验 dist/index.html 与 src/ 的一致性，并报出：缺了哪段、POOL 几人、
 * BOX 里几人被剔除、是否无图版。
 *
 * 可选基线对比（用于回归）：
 *   node scripts/verify.mjs --baseline <path/to/reference.html>
 *   与基线比对：7 段数据语义等价、业务逻辑逐字节一致、体积 ±10% 以内。
 *
 * 零依赖，仅 node 内置；全部相对路径。
 */
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const P = (...p) => path.join(ROOT, ...p);

const bytes = (s) => Buffer.byteLength(s, 'utf8');
const fmt = (n) =>
  n >= 1048576 ? (n / 1048576).toFixed(2) + ' MB' : (n / 1024).toFixed(1) + ' KB';

let failures = 0;
let warns = 0;
const ok = (m) => console.log('  ✅ ' + m);
const bad = (m) => { failures++; console.log('  ❌ ' + m); };
const warn = (m) => { warns++; console.log('  ⚠ ' + m); };

/* ── 从 JS 源码里抠出 `const NAME = <literal>` 的字面量 ─────── */
function sliceLiteral(src, name, open, close) {
  const head = 'const ' + name + ' = ';
  const i = src.indexOf(head);
  if (i < 0) return null;
  let depth = 0, start = null, inStr = false, esc = false;
  for (let k = i + head.length; k < src.length; k++) {
    const c = src[k];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') { inStr = true; continue; }
    if (c === open) { if (depth === 0) start = k; depth++; }
    else if (c === close) { depth--; if (depth === 0) return src.slice(start, k + 1); }
  }
  return null;
}

/** 深度相等，且**键顺序**也必须一致（发现重排即失败） */
function deepEqual(a, b) {
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
    return true;
  }
  if (a && typeof a === 'object') {
    if (!b || typeof b !== 'object' || Array.isArray(b)) return false;
    const ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (let i = 0; i < ka.length; i++) {
      if (ka[i] !== kb[i]) return false;
      if (!deepEqual(a[ka[i]], b[ka[i]])) return false;
    }
    return true;
  }
  return a === b;
}

const count = (v) => (Array.isArray(v) ? v.length : Object.keys(v || {}).length);

/* ── 0. 入口检查 ─────────────────────────────────────────── */

const distFile = P('dist', 'index.html');
if (!existsSync(distFile)) {
  console.error('❌ dist/index.html 不存在，请先跑 `npm run build`');
  process.exit(1);
}
const html = readFileSync(distFile, 'utf8');
const htmlBytes = bytes(html);

console.log(`校验 dist/index.html  ${fmt(htmlBytes)}\n`);

/* ── 1. 7 段数据 vs src/j  ───────────────────────────────── */

const SEGMENTS = [
  ['ENTRIES', '[', ']', 'src/data/entries.json'],
  ['STAGES', '{', '}', 'src/data/stages.json'],
  ['OPS', '[', ']', 'src/data/ops.json'],
  ['ENTRY_RULES', '{', '}', 'src/data/entry-rules.json'],
  ['MAPIDS', '{', '}', 'src/data/mapids.json'],
  ['AVATARS', '{', '}', 'src/assets/avatars.json'],
  ['ENEMY_AV', '{', '}', 'src/assets/enemy-av.json'],
];

console.log('数据段：');
const parsed = {};
for (const [name, o, c, rel] of SEGMENTS) {
  const lit = sliceLiteral(html, name, o, c);
  if (!lit) { bad(`${name} 段缺失（找不到 \`const ${name} = \`）`); continue; }

  let got;
  try { got = JSON.parse(lit); }
  catch (e) { bad(`${name} 段解析失败：${e.message}`); continue; }
  parsed[name] = got;

  const srcPath = P(rel);
  if (!existsSync(srcPath)) {
    warn(`${name}：源文件 ${rel} 不存在，跳过比对（计 ${count(got)} 条）`);
    continue;
  }
  const want = JSON.parse(readFileSync(srcPath, 'utf8'));
  // MAPIDS 是唯一会被 build 改写的段：值从裸 mapId 变成「mapId + 扩展名」，
  // 且只保留磁盘上真实存在的图。所以按「键集相等 + 值为裸 id 加一个扩展名」校验。
  let eq;
  if (name === 'MAPIDS') {
    const ka = Object.keys(want), kb = Object.keys(got);
    const keysOk = ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(got, k));
    const extRe = /\.(png|jpg|jpeg|webp)$/i;
    const valsOk = keysOk && ka.every((k) => {
      const v = got[k];
      return extRe.test(v) && v.replace(extRe, '') === want[k];
    });
    eq = keysOk && valsOk;
    if (keysOk && !valsOk) { bad(`${name} 的键对齐但取值不是「mapId+扩展名」`); continue; }
  } else {
    eq = deepEqual(want, got);
  }
  const label = `${name.padEnd(12)} ${String(count(got)).padStart(4)} 条  ${fmt(bytes(lit)).padStart(9)}`;
  eq ? ok(`${label}  ≡ ${rel}`) : bad(`${label}  ≠ ${rel}（内容或键序不一致）`);
}

/* ── 2. 业务逻辑逐字节一致 ───────────────────────────────── */

console.log('\n业务逻辑：');
const appPath = P('src/app/app.js');
if (!existsSync(appPath)) {
  bad('src/app/app.js 不存在');
} else {
  const app = readFileSync(appPath, 'utf8').replace(/\n+$/, '');
  html.includes(app)
    ? ok(`app.js ${fmt(bytes(app))} 逐字节出现在产物中`)
    : bad('app.js 未逐字节出现在产物中（被改写或未注入）');
}

/* ── 3. 哨兵完整性 ───────────────────────────────────────── */

console.log('\n哨兵注释：');
for (const tag of ['STAGES', 'OPS', 'AVATARS', 'RULES', 'MAPIDS', 'ENEMY_AV']) {
  const b = html.includes(`/* ${tag}:BEGIN */`);
  const e = html.includes(`/* ${tag}:END */`);
  b && e ? ok(`${tag} 对完整`) : bad(`${tag} 哨兵缺失（BEGIN=${b} END=${e}）`);
}

/* ── 4. 占位符漏网 ───────────────────────────────────────── */

const left = html.match(/\/\*__[A-Z_]+__\*\//g);
console.log('\n占位符：');
left ? bad('仍有未替换占位符：' + [...new Set(left)].join(', ')) : ok('无残留占位符');

/* ── 4b. 产物资源：MAPIDS 引用的图必须真的在 dist/maps/ 里 ──
   src="maps/x.jpg" 是相对 dist/index.html 解析的，图放在仓库根会导致全部破图。 */
console.log('\n产物资源：');
{
  const mi = parsed.MAPIDS || {};
  const files = Object.values(mi);
  if (!files.length) {
    warn('MAPIDS 为空（maps/ 未抓取），界面全部走「暂无预览图」占位');
  } else {
    const dir = P('dist', 'maps');
    const miss = existsSync(dir) ? files.filter((f) => !existsSync(path.join(dir, f))) : files;
    miss.length === 0
      ? ok(`dist/maps/ 覆盖 MAPIDS 全部 ${files.length} 个引用`)
      : bad(`dist/maps/ 缺 ${miss.length}/${files.length} 个图（前 5：${miss.slice(0, 5).join(', ')}）`);
  }
}

/* ── 5. BOX / POOL 口径 ──────────────────────────────────── */

console.log('\n干员池口径：');
// globalThis.__BOX__ 不是 `const`，单独抠
let BOX = null;
{
  const m = html.match(/globalThis\.__BOX__ = (\[[\s\S]*?\]);/);
  if (m) { try { BOX = JSON.parse(m[1]); } catch { /* ignore */ } }
}
if (!Array.isArray(BOX)) {
  bad('找不到 globalThis.__BOX__ 注入（BOX 未注入 → 运行时 POOL 为空）');
} else {
  // 有效 OPS = 产物里的 OPS + app.js 里 OPS.push 追加的名字
  const opsInHtml = parsed.OPS || [];
  const appSrc = existsSync(appPath) ? readFileSync(appPath, 'utf8') : '';
  const pushed = [];
  for (const m of appSrc.matchAll(/OPS\.push\(([\s\S]*?)\);/g)) {
    for (const x of m[1].matchAll(/"n"\s*:\s*"([^"]+)"/g)) pushed.push(x[1]);
  }
  const effective = new Set([...opsInHtml.map((o) => o.n), ...pushed]);
  const excluded = BOX.filter((n) => !effective.has(n));
  const pooL = BOX.length - excluded.length;

  console.log(`  OPS(表) ${opsInHtml.length} 名 + OPS.push ${pushed.length} 名 = 有效 ${effective.size} 名`);
  console.log(`  BOX ${BOX.length} 名  →  POOL（BOX ∩ 有效 OPS） ${pooL} 名`);

  if (excluded.length) {
    warn(`BOX 中 ${excluded.length} 名不在干员表，已剔除：${excluded.join('、')}`);
  } else {
    ok('BOX 全部命中干员表，POOL = BOX 条数');
  }

  // 界面文案不得硬写人数
  const hardcoded = html.match(/你的 box\s*\d+\s*名/);
  hardcoded
    ? bad(`界面文案硬编码了人数：${hardcoded[0]}（应为 POOL.length）`)
    : ok('界面文案未硬编码人数');

  // 头像覆盖情况（有效头像 = avatars.json 的键 + app.js 里 `AVATARS["X"] = ...` 运行时补的）
  const avJson = parsed.AVATARS || {};
  const avFromApp = [];
  for (const m of appSrc.matchAll(/AVATARS\["([^"]+)"\]\s*=/g)) avFromApp.push(m[1]);
  const avAll = new Set([...Object.keys(avJson), ...avFromApp]);
  const noAv = BOX.filter((n) => !avAll.has(n));
  if (Object.keys(avJson).length === 0 && avFromApp.length === 0) {
    warn(`无图版：AVATARS 为空，${BOX.length} 名全部退化为首字母块`);
  } else if (noAv.length) {
    warn(`BOX 中 ${noAv.length} 名无头像：${noAv.slice(0, 10).join('、')}${noAv.length > 10 ? '…' : ''}`);
  } else {
    ok(`BOX 全部有头像（avatars.json ${Object.keys(avJson).length} 条 + app.js 补 ${avFromApp.length} 条）`);
  }
}

/* ── 6. 可选基线对比 ─────────────────────────────────────── */

const bi = process.argv.indexOf('--baseline');
if (bi >= 0) {
  const bpath = process.argv[bi + 1];
  console.log('\n基线对比：');
  if (!bpath || !existsSync(path.resolve(bpath))) {
    bad(`基线文件不存在：${bpath}`);
  } else {
    const base = readFileSync(path.resolve(bpath), 'utf8');
    const baseBytes = bytes(base);
    const delta = (htmlBytes - baseBytes) / baseBytes;
    Math.abs(delta) <= 0.10
      ? ok(`体积 ${fmt(baseBytes)} → ${fmt(htmlBytes)}（${(delta * 100).toFixed(2)}%，在 ±10% 内）`)
      : bad(`体积偏差 ${(delta * 100).toFixed(2)}% 超出 ±10%`);

    for (const [name, o, c] of SEGMENTS) {
      const a = sliceLiteral(base, name, o, c);
      if (!a) { warn(`基线无 ${name} 段，跳过`); continue; }
      let av;
      try { av = JSON.parse(a); } catch { bad(`基线 ${name} 段解析失败`); continue; }
      const mine = parsed[name];
      if (mine === undefined) { bad(`产物缺 ${name} 段，无法比对`); continue; }
      if (name === 'MAPIDS') {
        // 基线是裸 mapId，产物是「mapId + 扩展名」：只比键集
        const kb = Object.keys(av), km = Object.keys(mine);
        const same = kb.length === km.length && kb.every((k) => Object.prototype.hasOwnProperty.call(mine, k));
        const extRe = /\.(png|jpg|jpeg|webp)$/i;
        const valsOk = same && kb.every((k) => mine[k].replace(extRe, '') === av[k]);
        same && valsOk
          ? ok(`${name} 与基线键集一致（${km.length} 条，值由 build 补了扩展名）`)
          : bad(`${name} 与基线不一致（键集或取值）`);
        continue;
      }
      deepEqual(av, mine)
        ? ok(`${name} 与基线语义等价（${count(mine)} 条）`)
        : bad(`${name} 与基线不一致`);
    }

    // 逻辑：基线里该段逻辑应与 src/app/app.js 一致
    const appSrc = existsSync(appPath) ? readFileSync(appPath, 'utf8').replace(/\n+$/, '') : '';
    if (appSrc) {
      base.includes(appSrc)
        ? ok('业务逻辑与基线逐字节一致')
        : warn('基线里的逻辑段与当前 app.js 不同（可能因 BOX 改造——预期内）');
    }
  }
}

/* ── 汇总 ────────────────────────────────────────────────── */

console.log('');
if (failures) {
  console.log(`❌ 校验失败：${failures} 项不通过${warns ? `，${warns} 条警告` : ''}`);
  process.exit(1);
}
console.log(`✅ 全部通过${warns ? `（${warns} 条警告，非阻塞）` : ''}`);
