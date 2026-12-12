#!/usr/bin/env node
/**
 * fetch-levels.mjs — 按 cache/manifest.json 增量拉关卡 JSON → data/levels/
 *
 * 用法：
 *   node scripts/fetch-levels.mjs [--dry-run] [--force] [--limit N]
 *
 * 幂等：目标文件已存在则跳过（--force 重拉全部）。
 * 落盘路径镜像上游：data/levels/<obt|activities>/.../level_xxx.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { P, ensureDir, fetchBuf, pool, fmtBytes, makeProgress, parseArgs } from './lib/common.mjs';

const BASE = 'https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData/master/';
const OUT_DIR = 'data/levels';
const CONCURRENCY = 6;

const args = parseArgs();

if (!fs.existsSync(P('cache/manifest.json'))) {
  console.error('缺少 cache/manifest.json —— 先跑 `node scripts/fetch-manifest.mjs`');
  process.exit(1);
}
const manifest = JSON.parse(fs.readFileSync(P('cache/manifest.json'), 'utf8'));

const all = manifest.levels || [];
const pending = [];
let skipped = 0;
for (const item of all) {
  // zh_CN/gamedata/levels/obt/main/level_main_00-01.json → data/levels/obt/main/level_main_00-01.json
  const rel = item.path.replace(/^zh_CN\/gamedata\//, '');
  const dst = P(OUT_DIR, rel.replace(/^levels\//, ''));
  if (!args.force && fs.existsSync(dst) && fs.statSync(dst).size > 0) { skipped++; continue; }
  pending.push({ ...item, dst });
}

const take = Math.min(pending.length, args.limit);
const plan = pending.slice(0, take);
const planBytes = plan.reduce((s, x) => s + (x.size || 0), 0);

console.log(`清单关卡：${all.length} 个`);
console.log(`已存在跳过：${skipped} 个`);
console.log(`待拉取：${pending.length} 个${take < pending.length ? `（本次限 ${take} 个）` : ''}`);
console.log(`预估体积：${fmtBytes(planBytes)}`);

if (args.dryRun) {
  console.log(`\n[dry-run] 将发出 ${plan.length} 个请求，约 ${fmtBytes(planBytes)}，未下载。`);
  process.exit(0);
}
if (!plan.length) {
  console.log('\n无新文件，已是最新。');
  process.exit(0);
}

const prog = makeProgress(plan.length, 50);
let ok = 0, fail = 0;
const failed = [];
const t0 = Date.now();

await pool(plan, CONCURRENCY, async (item) => {
  const url = BASE + item.path;
  try {
    const buf = await fetchBuf(url);
    ensureDir(path.dirname(item.dst));
    fs.writeFileSync(item.dst, buf);
    ok++;
  } catch (e) {
    fail++;
    failed.push({ path: item.path, err: e.message });
  } finally {
    prog.tick();
  }
});

console.log(`\n完成：成功 ${ok} / 失败 ${fail}，用时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
if (failed.length) {
  console.log('失败明细（前 10）：');
  for (const f of failed.slice(0, 10)) console.log(`  ${f.err}  ${f.path.split('/').pop()}`);
  console.log('可重跑本脚本续传（已下载的会跳过）。');
}
