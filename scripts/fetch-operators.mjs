#!/usr/bin/env node
/**
 * fetch-operators.mjs — 拉 character_table.json（ETag 条件请求），把**基础字段**
 * 合并进 src/data/ops.json。
 *
 * ⚠ 关键约束：ops.json 是**混血**数据——
 *     p/s/pos/blk/cost  ← character_table（本脚本负责）
 *     sub/nat/race      ← PRTS cargoquery（本脚本**不碰**，缺了留空）
 *   f（阵营/小队）与 x（性别）也由 PRTS 那头维护。
 *   ⇒ 必须是「合并」，不能整体覆盖，否则会抹掉 PRTS 侧字段。
 *
 * 用法：node scripts/fetch-operators.mjs [--dry-run] [--force]
 */
import fs from 'node:fs';
import { P, fmtBytes, parseArgs, loadCharacterTable, CT_URL } from './lib/common.mjs';

const OPS_PATH = 'src/data/ops.json';

/** character_table 的 profession 是英文枚举，ops.json 用中文 */
const PROF = {
  PIONEER: '先锋', SNIPER: '狙击', MEDIC: '医疗', CASTER: '术师',
  SUPPORT: '辅助', WARRIOR: '近卫', TANK: '重装', SPECIAL: '特种',
};
const POS = { MELEE: '近战位', RANGED: '远程位' };

const args = parseArgs();

if (!fs.existsSync(P(OPS_PATH))) {
  console.error(`缺少 ${OPS_PATH}`);
  process.exit(1);
}
const ops = JSON.parse(fs.readFileSync(P(OPS_PATH), 'utf8'));

console.log(`拉取干员表（带 ETag 条件请求）`);
console.log(`  ${CT_URL}`);

if (args.dryRun) {
  // dry-run 不下载：只报现状与将发生的事
  const etag = fs.existsSync(P('cache/character_table.etag'));
  const cached = fs.existsSync(P('cache/character_table.json'));
  console.log(`\n[dry-run] 将发 1 个条件请求（If-None-Match ${etag ? '有' : '无'}）`);
  console.log(`  本地缓存：${cached ? fmtBytes(fs.statSync(P('cache/character_table.json')).size) + '（命中 304 则复用）' : '无，将全额下载约 15.9 MB'}`);
  console.log(`  当前 ops.json：${ops.length} 名`);
  console.log(`  预计更新：${ops.length} 名的 p/s/pos/blk/cost；sub/nat/race 保持不动`);
  process.exit(0);
}

const { table, fromCache, bytes } = await loadCharacterTable(fs);
console.log(`  ${fromCache ? '复用缓存' : '已更新'}，${fmtBytes(bytes)}`);

/* ── 建名 → 基础字段 表 ──────────────────────────────────── */
const byName = new Map();
for (const [id, v] of Object.entries(table)) {
  if (!v || typeof v !== 'object' || !v.name) continue;
  if (!PROF[v.profession]) continue;              // 跳过 token/trap/未实装
  const a = v.phases?.[0]?.attributesKeyFrames?.[0]?.data;
  const rec = {
    p: PROF[v.profession],
    s: Number(v.rarity) + 1,
    pos: POS[v.position] || '',
    blk: a?.blockCnt ?? null,
    cost: a?.cost ?? null,
  };
  if (!byName.has(v.name)) byName.set(v.name, rec); // 同名取首个（与历史脚本一致）
}
console.log(`  表内可识别干员：${byName.size} 名`);

/* ── 合并（保留既有 sub/nat/race/f/x，不删不覆盖） ───────── */
const seen = new Set();
let updated = 0, unchanged = 0, statMiss = [];

for (const op of ops) {
  seen.add(op.n);
  const src = byName.get(op.n);
  if (!src) { statMiss.push(op.n); continue; }
  let changed = false;
  for (const k of ['p', 's', 'pos', 'blk', 'cost']) {
    if (src[k] !== undefined && src[k] !== null && op[k] !== src[k]) {
      op[k] = src[k];
      changed = true;
    }
  }
  changed ? updated++ : unchanged++;
}

/* ── 表里有、ops.json 没有的新干员：加为「基础字段版」 ──── */
const added = [];
for (const [name, rec] of byName) {
  if (seen.has(name)) continue;
  ops.push({ n: name, p: rec.p, s: rec.s, f: '', pos: rec.pos,
             x: '', sub: '', nat: '', race: '', blk: rec.blk, cost: rec.cost });
  added.push(name);
}

console.log(`\n合并结果：`);
console.log(`  更新 ${updated} 名 / 未变 ${unchanged} 名`);
console.log(`  新增 ${added.length} 名${added.length ? '：' + added.slice(0, 15).join('、') + (added.length > 15 ? ' …' : '') : ''}`);
console.log(`  表里找不到（保留原样，多为 PRTS 独有/新干员）：${statMiss.length} 名` +
            (statMiss.length ? '：' + statMiss.slice(0, 10).join('、') + (statMiss.length > 10 ? ' …' : '') : ''));
console.log(`  ⚠ sub/nat/race 未更新（那是 PRTS 侧的字段，本脚本不负责）`);

fs.writeFileSync(P(OPS_PATH), JSON.stringify(ops), 'utf8');
console.log(`\n已写入 ${OPS_PATH}（${ops.length} 名，${fmtBytes(fs.statSync(P(OPS_PATH)).size)}）`);
console.log('提示：新增干员缺 sub/nat/race，界面能跑但筛选会漏；需要时再跑 PRTS 补字段。');
