#!/usr/bin/env node
/**
 * build.mjs — 模板 + 数据 + 资产 + box → dist/index.html
 *
 * 占位符契约（与 src/template.html 严格对应）：
 *   - 6 个对象/数组段：`/*__NAME__*\/{}` ← marker 与紧邻的空字面量**作为整体**替换
 *     （只换 marker 会拼出 `{...}{}`，语法错误）
 *   - ENTRIES 例外：它多包一层 `[ ... ]`，整段替换
 *   - `/*__BOX__*\/` → `globalThis.__BOX__ = [...]`
 *   - `/*__APP__*\/` → src/app/app.js 全文
 *
 * 容错：src/assets/*.json 缺失 → 注入空对象 `{}`，产出「无图版」（界面退化成首字母块），
 *       构建不失败。理由：clone 后不必先跑 fetch，CI 里也没有素材。
 *
 * 零依赖，仅 node 内置；全部相对路径，根目录由 import.meta.url 推导。
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, copyFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const P = (...p) => path.join(ROOT, ...p);

const bytes = (s) => Buffer.byteLength(s, 'utf8');
const fmt = (n) =>
  n >= 1048576 ? (n / 1048576).toFixed(2) + ' MB' : (n / 1024).toFixed(1) + ' KB';

const warns = [];
const warn = (m) => { warns.push(m); };

/* --pwa：产出 dist/pwa/index.html —— 不注入 base64，图片运行时拉取。
   本地完整版 dist/index.html 行为完全不变。 */
const PWA = process.argv.includes('--pwa');
const OUT_SUB = PWA ? 'pwa' : '';

/* ── 读取工具 ────────────────────────────────────────────── */

function readText(rel, { optional = false } = {}) {
  const f = P(rel);
  if (!existsSync(f)) {
    if (optional) return null;
    throw new Error(`缺少必需文件：${rel}`);
  }
  return readFileSync(f, 'utf8');
}

function readJson(rel, opts = {}) {
  const txt = readText(rel, opts);
  if (txt === null) return null;
  try {
    return { raw: txt, value: JSON.parse(txt), bytes: bytes(txt) };
  } catch (e) {
    throw new Error(`${rel} 不是合法 JSON：${e.message}`);
  }
}

/* ── 占位符替换 ──────────────────────────────────────────── */

function replaceOnce(html, token, replacement, label) {
  const n = html.split(token).length - 1;
  if (n !== 1) {
    throw new Error(`占位符 ${label} 出现 ${n} 次（应为 1 次）——模板被改过？`);
  }
  return html.replace(token, () => replacement);
}

/* ── 1. 读模板与逻辑 ─────────────────────────────────────── */

let html = readText('src/template.html');
const tplBytes = bytes(html);

let app = readText('src/app/app.js');
app = app.replace(/\n+$/, ''); // 去掉尾部空行，避免和模板缩进叠加

/* ── 2. 读数据（必需） ───────────────────────────────────── */

const entries = readJson('src/data/entries.json');
const stages = readJson('src/data/stages.json');
const ops = readJson('src/data/ops.json');
const entryRules = readJson('src/data/entry-rules.json');
const mapidsRaw = readJson('src/data/mapids.json');

/* ── 2b. 地图按磁盘实际文件过滤（坑 #2） ───────────────────
 * 只注入 maps/ 里真实存在的图，MAPIDS 的值带上扩展名（.png/.jpg 自动识别），
 * 这样 app.js 不必硬编码后缀，也不会因为缺图而渲染破图 <img>。
 * maps/ 缺失 → MAPIDS 退化为 {}，界面走「暂无预览图」分支。 */
const MAP_EXTS = ['.png', '.jpg', '.jpeg', '.webp'];
let mapOnDisk = new Map(); // mapId → 扩展名
if (existsSync(P('maps'))) {
  for (const f of readdirSync(P('maps'))) {
    const ext = path.extname(f).toLowerCase();
    if (MAP_EXTS.includes(ext)) mapOnDisk.set(path.basename(f, path.extname(f)), ext);
  }
}
const mapidsFiltered = {};
const missingMaps = [];
for (const [code, id] of Object.entries(mapidsRaw.value)) {
  const ext = mapOnDisk.get(id);
  if (ext) mapidsFiltered[code] = id + ext;
  else missingMaps.push(code);
}
const mapsMeta = { have: Object.keys(mapidsFiltered).length, missing: missingMaps.length, dir: mapOnDisk.size };

/* ── 3. 读资产（可选 → 无图版） ──────────────────────────── */

const avatars = readJson('src/assets/avatars.json', { optional: true });
const enemyAv = readJson('src/assets/enemy-av.json', { optional: true });

if (!avatars) warn('src/assets/avatars.json 缺失 → 注入 {}（无图版：干员头像退化为首字母块）');
if (!enemyAv) warn('src/assets/enemy-av.json 缺失 → 注入 {}（无图版：敌人不显示头像）');

/* ── 4. 解析有效干员池 ───────────────────────────────────
   注意：OPS 在运行时还会被 app.js 里的 OPS.push(...) 追加（目前是 3 名新干员，
   连同 AVATARS[...] 占位头像一起硬编码在 app.js 内）。BOX 的合法性校验必须
   按「有效 OPS」算，否则会把这 3 名误报成拼写错误。 */
function pushedOperatorNames(source) {
  const out = [];
  for (const m of source.matchAll(/OPS\.push\(([\s\S]*?)\);/g)) {
    for (const x of m[1].matchAll(/"n"\s*:\s*"([^"]+)"/g)) out.push(x[1]);
  }
  return out;
}

const baseOpNames = ops.value.map((o) => o.n);
const pushed = pushedOperatorNames(app);
const effectiveOpNames = [...baseOpNames, ...pushed];
const effectiveSet = new Set(effectiveOpNames);

/* ── 5. 解析 box：box.json → box.example.json → 全图鉴 ───── */

function resolveBox() {
  for (const rel of ['config/box.json', 'config/box.example.json']) {
    const j = readJson(rel, { optional: true });
    if (j) {
      if (!Array.isArray(j.value)) throw new Error(`${rel} 必须是字符串数组`);
      return { source: rel, names: j.value.filter((x) => typeof x === 'string') };
    }
  }
  return { source: null, names: effectiveOpNames.slice() };
}

const box = resolveBox();
if (!box.source) {
  warn('config/box.json 与 config/box.example.json 都不存在 → BOX 回退为全图鉴（' +
       effectiveOpNames.length + ' 名）');
}

// 校验：BOX 里不在有效 OPS 中的名字 → 逐个警告，不阻塞构建
for (const n of box.names) {
  if (!effectiveSet.has(n)) {
    warn(`BOX 中的「${n}」不在干员表中（拼写错误或未收录），该名会被忽略` +
         `（不计入可用池，但也不报错）`);
  }
}
const poolNames = box.names.filter((n) => effectiveSet.has(n));

/* ── 6. 注入数据段 ───────────────────────────────────────── */

const J = (v) => JSON.stringify(v);

// ENTRIES：多包一层 []，整段替换
{
  const re = /\[\s*\/\*__ENTRIES__\*\/\s*\]/;
  if ((html.match(re) || []).length !== 1) {
    throw new Error('ENTRIES 占位块异常（应为 `[\\n  /*__ENTRIES__*/\\n]`）');
  }
  html = html.replace(re, () => J(entries.value));
}

// 6 个 marker + 空字面量，整段替换
// PWA 版：两段 base64 置空（改运行时拉），MAPIDS 只留裸 mapId（拼远程 URL 用）
const pairs = [
  ['/*__STAGES__*/{}', J(stages.value), 'STAGES'],
  ['/*__OPS__*/[]', J(ops.value), 'OPS'],
  ['/*__AVATARS__*/{}', PWA ? '{}' : (avatars ? J(avatars.value) : '{}'), 'AVATARS'],
  ['/*__ENTRY_RULES__*/{}', J(entryRules.value), 'ENTRY_RULES'],
  ['/*__MAPIDS__*/{}', J(PWA ? mapidsRaw.value : mapidsFiltered), 'MAPIDS'],
  ['/*__ENEMY_AV__*/{}', PWA ? '{}' : (enemyAv ? J(enemyAv.value) : '{}'), 'ENEMY_AV'],
];
for (const [token, payload, label] of pairs) {
  html = replaceOnce(html, token, payload, label);
}

/* ── 6b. 图片源：本地空 / PWA 注入远程基址 + 两张映射表 ──── */
let imgLoader = '';
let remoteMeta = null;
if (PWA) {
  const charIds = readJson('src/data/charids.json', { optional: true });
  const enemyKeys = readJson('src/data/enemy-keys.json', { optional: true });
  if (!charIds) warn('缺少 src/data/charids.json → PWA 干员头像将全部退化为首字母块');
  if (!enemyKeys) warn('缺少 src/data/enemy-keys.json → PWA 敌人图标将全部退化为色块');
  remoteMeta = {
    map: 'https://raw.githubusercontent.com/fexli/ArknightsResource/master/mapreview/',
    avatar: 'https://raw.githubusercontent.com/Aceship/Arknight-Images/main/avatars/',
    enemy: 'https://raw.githubusercontent.com/fexli/ArknightsResource/main/enemy/',
    charIds: charIds ? charIds.value : {},
    enemyKeys: enemyKeys ? enemyKeys.value : {},
  };
  imgLoader = 'globalThis.__REMOTE_IMG__ = ' + J(remoteMeta) + ';';
}
html = replaceOnce(html, '/*__IMG_LOADER__*/', imgLoader, 'IMG_LOADER');

// BOX：必须早于 app.js 执行（POOL 在 app.js 顶层就要读它）
// __BOX_SRC__ 告诉界面「这是不是用户真 box」，决定要不要被 localStorage/全图鉴覆盖
html = replaceOnce(
  html,
  '/*__BOX__*/',
  'globalThis.__BOX__ = ' + J(box.names) + ';\n'
  + 'globalThis.__BOX_SRC__ = ' + J(box.source ? box.source.split('/').pop() : 'all') + ';',
  'BOX'
);

// APP：业务逻辑
html = replaceOnce(html, '/*__APP__*/', app, 'APP');

/* ── 7. 自检：不许有占位符漏网 ───────────────────────────── */

const leftover = html.match(/\/\*__[A-Z_]+__\*\//g);
if (leftover) throw new Error('仍有占位符未替换：' + [...new Set(leftover)].join(', '));

/* ── 8. 写出 ─────────────────────────────────────────────── */

/* ── 7b. PWA 壳：manifest / theme-color / Service Worker 注册 ── */
/* 只在 PWA 模式下注入，本地单文件版一个字节都不动。 */

if (PWA) {
  const headExtra =
    '  <link rel="manifest" href="manifest.webmanifest">\n'
    + '  <meta name="theme-color" content="#12161f">\n'
    + '  <meta name="mobile-web-app-capable" content="yes">\n'
    + '  <link rel="icon" href="icons/favicon.png">\n'
    /* 提前和图片源建连：PWA 版一抽签就要拉地图/头像，预连接可省一次 TLS 握手（约 100~300ms） */
    + '  <link rel="preconnect" href="https://raw.githubusercontent.com" crossorigin>\n'
    + '  <link rel="dns-prefetch" href="https://raw.githubusercontent.com">\n';
  if (!html.includes('</head>')) throw new Error('模板缺少 </head>，无法注入 PWA 外壳');
  html = html.replace('</head>', headExtra + '</head>');

  const swReg =
    '<script>if("serviceWorker" in navigator){window.addEventListener("load",function(){'
    + 'navigator.serviceWorker.register("sw.js").catch(function(){});});}</script>\n';
  if (!html.includes('</body>')) throw new Error('模板缺少 </body>，无法注册 Service Worker');
  html = html.replace('</body>', swReg + '</body>');
}

/* ── 8. 写出 ─────────────────────────────────────────────── */

const outDir = PWA ? P('dist', 'pwa') : P('dist');
mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'index.html');
writeFileSync(outFile, html, 'utf8');
const outBytes = bytes(html);

/* ── 8b. PWA 外壳文件：必须与 index.html 同目录，否则 scope 不对 ── */

const pwaShell = [];
if (PWA) {
  const shellSrc = P('pwa');
  const walk = (from, to) => {
    for (const ent of readdirSync(from, { withFileTypes: true })) {
      const s = path.join(from, ent.name);
      const d = path.join(to, ent.name);
      if (ent.isDirectory()) { mkdirSync(d, { recursive: true }); walk(s, d); }
      else { copyFileSync(s, d); pwaShell.push(path.relative(outDir, d).split(path.sep).join('/')); }
    }
  };
  if (existsSync(shellSrc)) walk(shellSrc, outDir);
  else warn('缺少 pwa/ 目录 → PWA 产物没有 manifest 与 Service Worker，无法「添加到主屏幕」');
}

/* 地图必须跟着产物走：src="maps/x.jpg" 是相对 index.html 解析的，
   只放在仓库根会导致产物下全部破图。这里只拷 MAPIDS 实际引用到的那些。
   PWA 版不拷 —— 它运行时从远程拉。 */
let copiedMaps = 0, copyBytes = 0, copySkip = 0;
if (!PWA && mapsMeta.have > 0) {
  mkdirSync(path.join(outDir, 'maps'), { recursive: true });
  for (const fname of new Set(Object.values(mapidsFiltered))) {
    const src = P('maps', fname);
    const dst = path.join(outDir, 'maps', fname);
    if (existsSync(dst) && statSync(dst).size === statSync(src).size) { copySkip++; continue; }
    copyFileSync(src, dst);
    copiedMaps++;
    copyBytes += statSync(src).size;
  }
}

/* ── 9. 报告（只打印字节数与计数，绝不打印数据体） ───────── */

const row = (label, b) => console.log(`  ${label.padEnd(13)} ${fmt(b).padStart(10)}`);
console.log('构建段体积：');
row('template', tplBytes);
row('ENTRIES', entries.bytes);
row('STAGES', stages.bytes);
row('OPS', ops.bytes);
row('ENTRY_RULES', entryRules.bytes);
row('MAPIDS', bytes(J(mapidsFiltered)));
row('AVATARS', avatars ? avatars.bytes : 0);
row('ENEMY_AV', enemyAv ? enemyAv.bytes : 0);
row('app.js', bytes(app));
row('BOX', bytes(J(box.names)));

console.log('\n干员池：');
console.log(`  ops.json ${baseOpNames.length} 名 + app.js OPS.push ${pushed.length} 名 = 有效 ${effectiveOpNames.length} 名`);
console.log(`  BOX 来源：${box.source || '（回退全图鉴）'} → ${box.names.length} 名`);
console.log(`  POOL（BOX ∩ 有效 OPS）：${poolNames.length} 名`);

const mode = PWA ? 'PWA 版 · 图片运行时拉取'
  : (avatars && enemyAv ? '完整版' : '无图版');
console.log(`\n产物：${PWA ? 'dist/pwa/index.html' : 'dist/index.html'}  ${fmt(outBytes)}  （${mode}）`);

/* 地图覆盖 */
console.log('\n地图：');
console.log(`  maps/ 内图片 ${mapsMeta.dir} 个 · MAPIDS 注入 ${mapsMeta.have} 条 · 缺 ${mapsMeta.missing} 张`);
console.log(PWA
  ? `  PWA 版不拷地图：运行时从 fexli 按需拉取（已配 ${Object.keys(mapidsRaw.value).length} 个裸 mapId）`
  : `  已同步到 dist/maps/：新增 ${copiedMaps} 个（${fmt(copyBytes)}），已存在跳过 ${copySkip} 个`);
if (mapsMeta.missing) {
  const sample = missingMaps.slice(0, 10).join('、');
  console.log(`  缺口示例：${sample}${mapsMeta.missing > 10 ? ` …（共 ${mapsMeta.missing}）` : ''}`);
  console.log('  缺图关卡在界面显示「暂无预览图」文字占位，不渲染 <img>（不会破图）。');
}

if (warns.length) {
  console.log(`\n⚠ 警告 ${warns.length} 条（不阻塞构建）：`);
  for (const w of warns) console.log('  - ' + w);
}

/* --strict：给 CI 用，缺图即失败 */
if (process.argv.includes('--strict') && mapsMeta.missing > 0) {
  console.error(`\n❌ --strict：缺 ${mapsMeta.missing} 张地图，退出码 1`);
  process.exit(1);
}
