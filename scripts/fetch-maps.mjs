#!/usr/bin/env node
/**
 * fetch-maps.mjs — 拉关卡地图预览图 → maps/<mapId>.png
 *
 * 双源策略（按可靠性排序）：
 *   1) fexli/ArknightsResource  mapreview/{mapId}.png   —— 可并发
 *   2) torappu.prts.wiki        assets/map_preview/{mapId}.png —— 仅 404 时降级，
 *      必须串行 + sleep 0.35s（PRTS 把限流伪装成 404，并发会被判死）
 *
 * 用法：node scripts/fetch-maps.mjs [--dry-run] [--force] [--limit N]
 *
 * mapId 来源：src/data/mapids.json 的值（去重）。磨难关（tough_*）本身没有预览图，
 * 属游戏特性，拉不到是正常的，不计入失败。
 */
import fs from 'node:fs';
import { P, ensureDir, fetchBuf, pool, sleep, fmtBytes, makeProgress, parseArgs, HttpError } from './lib/common.mjs';

const FEXLI = (id) => `https://raw.githubusercontent.com/fexli/ArknightsResource/master/mapreview/${id}.png`;
const PRTS = (id) => `https://torappu.prts.wiki/assets/map_preview/${id}.png`;
const OUT_DIR = 'maps';
const CONCURRENCY = 6;
const PRTS_DELAY = 350;

const args = parseArgs();

const mapidsPath = P('src/data/mapids.json');
if (!fs.existsSync(mapidsPath)) {
  console.error('缺少 src/data/mapids.json');
  process.exit(1);
}
const mapids = JSON.parse(fs.readFileSync(mapidsPath, 'utf8'));
const ids = [...new Set(Object.values(mapids))].filter(Boolean).sort();

ensureDir(P(OUT_DIR));

const pending = [];
let skipped = 0;
// 已有文件可能是 .png 也可能是历史遗留的 .jpg —— 任一存在即视为已就绪（与 build 的判定保持一致）
const EXTS = ['.png', '.jpg', '.jpeg', '.webp'];
for (const id of ids) {
  const has = EXTS.some((e) => {
    const f = P(OUT_DIR, id + e);
    return fs.existsSync(f) && fs.statSync(f).size > 512;
  });
  if (!args.force && has) { skipped++; continue; }
  pending.push({ id, dst: P(OUT_DIR, id + '.png') });
}

const take = Math.min(pending.length, args.limit);
const plan = pending.slice(0, take);

console.log(`mapId 唯一值：${ids.length} 个`);
console.log(`已有图片跳过：${skipped} 个`);
console.log(`待拉取：${pending.length} 个${take < pending.length ? `（本次限 ${take} 个）` : ''}`);
// 实测：fexli 预览图约 200 KB/张；PRTS 兜底约 660 KB/张
console.log(`预估体积：约 ${fmtBytes(plan.length * 200 * 1024)}（按 fexli 200 KB/张 实测均值）`);

if (args.dryRun) {
  console.log(`\n[dry-run] 阶段1 将向 fexli 发 ${plan.length} 个请求；`);
  console.log(`          阶段2 仅对 404 的走 PRTS（串行，每张间隔 ${PRTS_DELAY}ms）。未下载。`);
  process.exit(0);
}
if (!plan.length) {
  console.log('\n无新地图，已是最新。');
  process.exit(0);
}

const t0 = Date.now();

/* ── 阶段 1：fexli（并发） ──────────────────────────────── */
console.log('\n阶段1：fexli/ArknightsResource（并发 ' + CONCURRENCY + '）');
const prog1 = makeProgress(plan.length, 50);
const needsPrts = [];
let ok1 = 0;

await pool(plan, CONCURRENCY, async (item) => {
  try {
    const buf = await fetchBuf(FEXLI(item.id));
    if (buf.length < 512) throw new Error('too small');
    fs.writeFileSync(item.dst, buf);
    ok1++;
  } catch {
    needsPrts.push(item);
  } finally {
    prog1.tick();
  }
});
console.log(`  fexli 命中 ${ok1} 张，待降级 ${needsPrts.length} 张`);

/* ── 阶段 2：PRTS（严格串行 + sleep） ───────────────────── */
let ok2 = 0, fail = 0;
const notFound = [];
if (needsPrts.length) {
  console.log(`\n阶段2：PRTS 兜底（串行，间隔 ${PRTS_DELAY}ms）`);
  const prog2 = makeProgress(needsPrts.length, 50);
  for (const item of needsPrts) {
    try {
      const buf = await fetchBuf(PRTS(item.id));
      if (buf.length < 512) throw new Error('too small');
      fs.writeFileSync(item.dst, buf);
      ok2++;
    } catch (e) {
      if (e instanceof HttpError && (e.status === 404 || e.status === 403)) notFound.push(item.id);
      else { fail++; if (fail <= 5) console.log(`  ✗ ${item.id}: ${e.message}`); }
    } finally {
      prog2.tick();
      await sleep(PRTS_DELAY); // 串行节流，两个源之间也留间隔
    }
  }
}

const tough = notFound.filter((id) => /tough/i.test(id));
const other = notFound.filter((id) => !/tough/i.test(id));
console.log(`\n完成：fexli ${ok1} + PRTS ${ok2} = ${ok1 + ok2} 张，用时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
console.log(`  两个源都 404：${notFound.length} 张（其中磨难 tough_* ${tough.length} 张，属正常）`);
if (other.length) {
  console.log(`  ⚠ 非磨难关缺失 ${other.length} 张（前 10）：${other.slice(0, 10).join(', ')}`);
}
if (fail) console.log(`  网络失败 ${fail} 张，可重跑续传。`);
console.log('下一步：node scripts/build.mjs （会自动只注入磁盘上真实存在的图）');
