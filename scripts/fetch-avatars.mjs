#!/usr/bin/env node
/**
 * fetch-avatars.mjs — 拉干员头像 → src/assets/avatars.json（base64 dataURL）
 *
 * 用法：node scripts/fetch-avatars.mjs [--dry-run] [--force] [--limit N]
 *
 * ⚠ 已知限制（零依赖的代价，如实说明）：
 *   原始工程用 Pillow 把头像压到 64×64 JPEG(q72)，440 张才 993 KB。
 *   纯 Node 无法解码/缩放图片，本脚本只能**原样嵌入**上游 PNG，
 *   体积会显著大于随包资产（约 10–40 倍）。要小体积请自备图片处理工具，
 *   或直接沿用仓库里已有的 src/assets/avatars.json。
 *
 * 幂等：avatars.json 里已有该干员的条目就跳过（--force 重拉全部）。
 */
import fs from 'node:fs';
import { P, ensureDir, fetchBuf, pool, fmtBytes, makeProgress, parseArgs, loadCharacterTable } from './lib/common.mjs';

const ACESHIP = (id) => `https://raw.githubusercontent.com/Aceship/Arknight-Images/main/avatars/${id}.png`;
const OPS_PATH = 'src/data/ops.json';
const OUT_PATH = 'src/assets/avatars.json';
const CONCURRENCY = 6;
const ASSUME_BYTES = 60 * 1024; // 每张粗估，用于 dry-run

const args = parseArgs();

if (!fs.existsSync(P(OPS_PATH))) {
  console.error(`缺少 ${OPS_PATH}`);
  process.exit(1);
}
const ops = JSON.parse(fs.readFileSync(P(OPS_PATH), 'utf8'));

console.log('拉取干员表以取 charId（带 ETag）…');
if (args.dryRun) {
  console.log(`\n[dry-run] 将发 1 个条件请求（干员表）+ 每位待拉干员 1 个头像请求`);
  console.log(`  当前 ops.json：${ops.length} 名`);
  const existing = fs.existsSync(P(OUT_PATH)) ? JSON.parse(fs.readFileSync(P(OUT_PATH), 'utf8')) : {};
  const have = ops.filter((o) => existing[o.n]).length;
  const need = ops.length - have;
  console.log(`  已有头像：${have} 名 / 待拉：${need} 名`);
  console.log(`  预估下载：约 ${fmtBytes(need * ASSUME_BYTES)}（按 60 KB/张 粗估；不缩放，体积偏大）`);
  console.log(`  预估产出：约 ${fmtBytes(need * ASSUME_BYTES * 1.37)}（base64 膨胀 ≈ +37%）`);
  process.exit(0);
}

const { table, fromCache } = await loadCharacterTable(fs);
console.log(`  干员表 ${fromCache ? '复用缓存' : '已更新'}`);

const nameToId = new Map();
for (const [id, v] of Object.entries(table)) {
  if (!v || typeof v !== 'object' || !v.name) continue;
  if (!nameToId.has(v.name)) nameToId.set(v.name, id);
}

ensureDir(P('src/assets'));
let avatars = {};
if (fs.existsSync(P(OUT_PATH))) {
  try { avatars = JSON.parse(fs.readFileSync(P(OUT_PATH), 'utf8')); } catch { avatars = {}; }
}
const before = Object.keys(avatars).length;

const tasks = [], noId = [];
for (const op of ops) {
  const id = nameToId.get(op.n);
  if (!id) { noId.push(op.n); continue; }
  if (!args.force && avatars[op.n]) continue;
  tasks.push({ name: op.n, id });
}

const take = Math.min(tasks.length, args.limit);
const plan = tasks.slice(0, take);

console.log(`\n可映射 charId：${ops.length - noId.length} / ${ops.length}` +
            (noId.length ? `（无 id：${noId.slice(0, 8).join('、')}${noId.length > 8 ? ' …' : ''}）` : ''));
console.log(`已有头像跳过：${before} 条`);
console.log(`待拉取：${tasks.length} 个${take < tasks.length ? `（本次限 ${take} 个）` : ''}`);

if (!plan.length) {
  console.log('\n无新头像，已是最新。');
  process.exit(0);
}

const prog = makeProgress(plan.length, 50);
let ok = 0, fail = 0;
const failed = [];
const t0 = Date.now();

await pool(plan, CONCURRENCY, async (item) => {
  try {
    const buf = await fetchBuf(ACESHIP(item.id));
    if (buf.length < 512) throw new Error('too small');
    avatars[item.name] = 'data:image/png;base64,' + buf.toString('base64');
    ok++;
  } catch (e) {
    fail++;
    failed.push({ name: item.name, err: e.message });
  } finally {
    prog.tick();
  }
});

fs.writeFileSync(P(OUT_PATH), JSON.stringify(avatars), 'utf8');
const size = fs.statSync(P(OUT_PATH)).size;

console.log(`\n完成：成功 ${ok} / 失败 ${fail}，用时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
if (failed.length) {
  console.log('失败明细（前 8）：');
  for (const f of failed.slice(0, 8)) console.log(`  ${f.err}  ${f.name}`);
  console.log('（Aceship 没有新干员是常态，可重跑续传。）');
}
console.log(`\n已写入 ${OUT_PATH}：${Object.keys(avatars).length} 条，${fmtBytes(size)}`);
console.log('⚠ 未做缩放，体积远大于随包资产；如需小体积请自行压图后覆盖。');
console.log('下一步：node scripts/build.mjs');
