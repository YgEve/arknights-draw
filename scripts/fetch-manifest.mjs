#!/usr/bin/env node
/**
 * fetch-manifest.mjs — 拉 Kengxxiao/ArknightsGameData 的文件树，落 cache/manifest.json，
 * 并与上一次的树 diff，报出新增 / 消失的关卡文件。
 *
 * 用法：
 *   node scripts/fetch-manifest.mjs [--dry-run]
 *   环境变量 GITHUB_TOKEN 可选（未认证 60 次/小时，认证 5000 次/小时）
 *
 * 说明：默认分支是 master（不是 main，会 404）。
 */
import fs from 'node:fs';
import { P, ensureDir, fetchJson, fmtBytes, parseArgs } from './lib/common.mjs';

const REPO = 'Kengxxiao/ArknightsGameData';
const BRANCH = 'master';
const TREE_URL = `https://api.github.com/repos/${REPO}/git/trees/${BRANCH}?recursive=1`;

const MANIFEST = 'cache/manifest.json';
const PREV = 'cache/manifest.prev.json';

/** 关卡 JSON 的路径判定（与 fetch-levels 保持一致） */
export const isLevelPath = (p) =>
  /^zh_CN\/gamedata\/levels\/(obt|activities)\/.+\.json$/.test(p) &&
  /(^|\/)level_[^/]*\.json$/.test(p);

const args = parseArgs();

ensureDir(P('cache'));

const headers = { Accept: 'application/vnd.github+json' };
if (process.env.GITHUB_TOKEN) {
  headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  console.log('已使用 GITHUB_TOKEN（限额 5000/小时）');
} else {
  console.log('未设置 GITHUB_TOKEN（限额 60/小时，单次够用）');
}

console.log(`拉取文件树：${REPO}@${BRANCH} …`);
let tree;
try {
  tree = await fetchJson(TREE_URL, { headers });
} catch (e) {
  if (e.hint) {
    console.error(`\n❌ ${e.hint}`);
    console.error('   放行后重跑：GITHUB_TOKEN=xxx node scripts/fetch-manifest.mjs');
  } else {
    console.error(`\n❌ 拉取文件树失败：${e.message}`);
  }
  console.error('   （fetch-levels / fetch-maps 依赖本脚本产出的 cache/manifest.json）');
  process.exit(1);
}

if (!Array.isArray(tree.tree)) throw new Error('返回里没有 tree 字段');
if (tree.truncated) {
  console.log('⚠ GitHub 报告树被截断（truncated=true），结果可能不全');
}

const blobs = tree.tree.filter((x) => x.type === 'blob');
const levels = blobs.filter((x) => isLevelPath(x.path));
const chars = blobs.filter((x) => x.path === 'zh_CN/gamedata/excel/character_table.json');
const levelBytes = levels.reduce((s, x) => s + (x.size || 0), 0);

console.log(`\n文件树：${blobs.length} 个 blob`);
console.log(`  关卡 JSON：${levels.length} 个，合计 ${fmtBytes(levelBytes)}`);
console.log(`  干员表：${chars.length ? '1 个，' + fmtBytes(chars[0].size || 0) : '未找到'}`);

/* ── 与上次 diff ─────────────────────────────────────────── */
let prevPaths = null;
if (fs.existsSync(P(PREV)) || fs.existsSync(P(MANIFEST))) {
  const src = fs.existsSync(P(MANIFEST)) ? P(MANIFEST) : P(PREV);
  try {
    const old = JSON.parse(fs.readFileSync(src, 'utf8'));
    prevPaths = new Set((old.levels || []).map((p) => p.path));
    console.log(`\n上次清单：${prevPaths.size} 个关卡（来自 ${src.replace(P() + '/', '')}）`);
  } catch {
    console.log('上次清单解析失败，按首次运行处理');
  }
}

const nowPaths = new Set(levels.map((x) => x.path));
if (prevPaths) {
  const added = [...nowPaths].filter((p) => !prevPaths.has(p));
  const removed = [...prevPaths].filter((p) => !nowPaths.has(p));
  console.log(`  新增 ${added.length} 个 / 消失 ${removed.length} 个`);
  const show = (label, arr) => {
    if (!arr.length) return;
    console.log(`  ${label}（前 10）：`);
    for (const p of arr.slice(0, 10)) console.log('    ' + p.split('/').pop());
    if (arr.length > 10) console.log(`    …还有 ${arr.length - 10} 个`);
  };
  show('新增', added);
  show('消失', removed);
  if (!added.length && !removed.length) console.log('  与上次完全一致');
}

if (args.dryRun) {
  console.log('\n[dry-run] 不写文件。');
  process.exit(0);
}

// 旧清单降级为 prev，再写新清单
if (fs.existsSync(P(MANIFEST))) {
  fs.copyFileSync(P(MANIFEST), P(PREV));
}
fs.writeFileSync(
  P(MANIFEST),
  JSON.stringify(
    {
      repo: REPO,
      branch: BRANCH,
      fetchedAt: new Date().toISOString(),
      treeSha: tree.sha || '',
      blobCount: blobs.length,
      levels: levels.map((x) => ({ path: x.path, size: x.size || 0 })),
    },
    null,
    1
  ),
  'utf8'
);
console.log(`\n已写入 ${MANIFEST}（${fmtBytes(fs.statSync(P(MANIFEST)).size)}）`);
console.log('下一步：node scripts/fetch-levels.mjs');
