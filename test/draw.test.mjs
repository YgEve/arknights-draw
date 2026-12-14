/**
 * 抽签页逻辑回归 —— 迁移自原始单文件工程的 test_draw.mjs
 *
 * 做法：从产物 dist/index.html 里抠出整个 <script>，用最小 DOM 桩喂进 node:vm 跑起来，
 *      再直接调用页面内部函数做断言。测的是**产物本身**，不会与源码漂移。
 *
 * 改动（相对原版）：
 *   - 绝对路径 → 相对路径（本文件推导仓库根）
 *   - 目标从源 index.html 改为 dist/index.html（需先 npm run build）
 *   - process.exit → node:test 断言 + 定时器清理
 *   - 断言 30 项全部保留（原 README 写"32 项"是笔误）
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DIST = path.join(ROOT, 'dist', 'index.html');

test('抽签页逻辑回归（31 项断言）', async (t) => {
  assert.ok(
    existsSync(DIST),
    'dist/index.html 不存在——请先 `npm run build`'
  );

  const html = readFileSync(DIST, 'utf8');
  const m = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(m, '产物中找不到 <script> 块');
  const js = m[1];

  /* ── DOM 桩 ─────────────────────────────────────────────── */

  class El {
    constructor(tag) {
      this.tagName = tag;
      this.children = [];
      this.style = {};
      this.dataset = {};
      this._html = '';
      this.disabled = false;
      this._listeners = {};
      this._text = '';
      this.value = '';
      this.checked = false;
      this.classList = {
        _s: new Set(),
        add: (c) => this.classList._s.add(c),
        remove: (c) => this.classList._s.delete(c),
        contains: (c) => this.classList._s.has(c),
        toggle: (c, f) => {
          const on = f === undefined ? !this.classList._s.has(c) : !!f;
          if (on) this.classList._s.add(c);
          else this.classList._s.delete(c);
        },
      };
    }
    set innerHTML(v) { this._html = v; this.children = []; }
    get innerHTML() { return this._html; }
    appendChild(c) { this.children.push(c); return c; }
    addEventListener(t, f) { (this._listeners[t] ||= []).push(f); }
    fire(t) { (this._listeners[t] || []).forEach((f) => f()); }
    click() { this.fire('click'); }
    set textContent(v) { this._text = v; }
    get textContent() { return this._text; }
  }

  const IDs = [
    'cards', 'empty', 'hist-list', 'toast', 'redraw', 'copy', 'clear', 'summary',
    'stage-code', 'stage-high', 'stage-air', 'stage-dot', 'stage-deploy', 'stage-hint',
    'stage-list', 'stage-scope', 'stage-random', 'stage-result', 'roster-box',
    'roster-count', 'roster-edit', 'roster-text', 'eligible',
    /* 2026-12-02 第二轮 A/D/G 新增 */
    'oneclick', 'redraw-stage', 'mode-label',
  ];
  const byId = {};
  IDs.forEach((id) => (byId[id] = new El('div')));
  byId['stage-high'].checked = true;
  byId['stage-deploy'].value = '12';

  // 关卡范围多选（2026-12-01；2026-12-02 删掉资源/剿灭两类）
  const scopeBoxes = ['main', 'hard', 'act'].map((v) => {
    const e = new El('input');
    e.value = v;
    e.checked = true;
    return e;
  });
  const setScope = (v) =>
    scopeBoxes.forEach((b) => {
      b.checked = v === 'all' || (Array.isArray(v) && v.includes(b.value));
    });
  setScope('all');

  const modeBtns = ['1', '3', '5'].map((mm) => {
    const e = new El('button');
    e.dataset.mode = mm;
    return e;
  });

  const document = {
    getElementById: (id) => byId[id],
    querySelectorAll: (sel) => {
      if (sel === '.modes button') return modeBtns;
      if (sel === '#stage-scope-chips input.scope:checked') return scopeBoxes.filter((b) => b.checked);
      return [];
    },
    createElement: (tag) => new El(tag),
  };

  const mem = new Map();
  const localStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, v),
    removeItem: (k) => mem.delete(k),
  };

  /* 定时器：记账，测试结束统一清掉，避免 node:test 挂住 */
  const timerIds = new Set();
  const sandbox = {
    document,
    localStorage,
    console,
    setTimeout: (fn, ms) => {
      const id = setTimeout(fn, ms);
      timerIds.add(id);
      return id;
    },
    setInterval: (fn, ms) => {
      const id = setInterval(fn, ms);
      timerIds.add(id);
      return id;
    },
    clearInterval: (id) => {
      timerIds.delete(id);
      clearInterval(id);
    },
    clearTimeout: (id) => {
      timerIds.delete(id);
      clearTimeout(id);
    },
    navigator: {},
    Date,
    Math,
    JSON,
  };
  t.after(() => {
    for (const id of timerIds) {
      clearTimeout(id);
      clearInterval(id);
    }
    timerIds.clear();
  });

  vm.createContext(sandbox);
  vm.runInContext(js, sandbox);

  const ENTRIES = vm.runInContext('ENTRIES', sandbox);
  const stageAllowed = vm.runInContext('stageAllowed', sandbox);

  const delay = (ms) => new Promise((r) => setTimeout(r, ms));

  /* ── 断言收集器（对应原版 check()） ─────────────────────── */

  const fails = [];
  let pass = 0;
  const check = (name, cond, extra = '') => {
    if (cond) { pass++; t.diagnostic('PASS  ' + name); }
    else { fails.push(name + (extra ? ' —— ' + extra : '')); t.diagnostic('FAIL  ' + name + (extra ? ' —— ' + extra : '')); }
  };

  /* ── 1) 三种模式来回切，按钮必须恢复 ───────────────────── */
  for (const [idx, n] of [[0, 1], [1, 3], [2, 5], [0, 1]]) {
    modeBtns[idx].click();
    await delay(900);
    check(
      `模式 ${modeBtns[idx].dataset.mode}：卡片 ${byId.cards.children.length}/${n}，按钮可点`,
      byId.cards.children.length === n && modeBtns.every((b) => !b.disabled)
    );
  }

  /* ── 2) 无高台 → 永远抽不到「只能使用远程位」 ──────────── */
  byId['stage-high'].checked = false;
  sandbox.readStage();
  let bad = 0;
  for (let i = 0; i < 300; i++) if (sandbox.pick(5).some((e) => e.t.includes('只能使用远程位'))) bad++;
  check('无高台时排除「只能使用远程位」', bad === 0, `300 次抽取命中 ${bad} 次`);

  /* ── 3) 部署位 4 不应再剔除编队词条（编队上限按 13 算） ── */
  byId['stage-deploy'].value = '4';
  sandbox.readStage();
  let capBad = 0;
  for (let i = 0; i < 300; i++) if (sandbox.pick(5).some((e) => e.t.includes('编队上限'))) capBad++;
  check('部署位 4 不影响编队上限（编队按 13 算）', capBad > 0, `300 次命中 ${capBad} 次`);

  /* ── 4) 有空中单位 → 难度 +1（只断言增量） ────────────── */
  const sniper = ENTRIES.find((e) => e.t.includes('禁用【狙击】'));
  const before = sandbox.lvOf(sniper).lv;
  byId['stage-air'].checked = true;
  sandbox.readStage();
  const after = sandbox.lvOf(sniper).lv;
  check('空中单位让「禁用狙击」难度 +1', after === before + 1, `${before} → ${after}`);

  /* ── 5) 正常图恢复后，全部词条可抽 ─────────────────────── */
  byId['stage-high'].checked = true;
  byId['stage-air'].checked = false;
  byId['stage-deploy'].value = '12';
  setScope('all');
  sandbox.readStage();
  check(
    '常规图恢复：词条池完整',
    ENTRIES.filter(stageAllowed).length === ENTRIES.length,
    `${ENTRIES.filter(stageAllowed).length}/${ENTRIES.length}`
  );

  /* ── 6) 关卡自动识别 ───────────────────────────────────── */
  const STAGES = vm.runInContext('STAGES', sandbox);
  check('STAGES 已注入', Object.keys(STAGES).length > 300, Object.keys(STAGES).length + ' 关');

  byId['stage-code'].value = '1-7';
  byId['stage-code'].fire('change');
  check(
    '1-7 自动带出：部署位 8 / 可放远程',
    byId['stage-deploy'].value === '8' && byId['stage-high'].checked === true,
    'deploy=' + byId['stage-deploy'].value + ' high=' + byId['stage-high'].checked
  );

  // 掉血标记：原本只有资源关（AP-*）带 t=1；2026-12-02 资源关整类删掉后库里应无掉血关
  const dotStages = Object.keys(STAGES).filter((c) => STAGES[c].t === 1);
  byId['stage-code'].value = dotStages.length ? dotStages[0] : '1-7';
  byId['stage-code'].fire('change');
  check(
    '掉血标记覆盖正确',
    byId['stage-dot'].checked === (dotStages.length > 0),
    dotStages.length ? dotStages[0] : '库中已无掉血关（资源关已删）'
  );

  // ALL 地块的关（原用 CE-5，资源关已删）→ 换成主题曲 14-11
  byId['stage-code'].value = '14-11';
  byId['stage-code'].fire('change');
  check('14-11 可放远程位（ALL 地块）', byId['stage-high'].checked === true);

  check(
    '下拉候选数量 == 关卡数',
    byId['stage-list'].children.length === Object.keys(STAGES).length,
    byId['stage-list'].children.length + '/' + Object.keys(STAGES).length
  );

  /* ── 7) 关卡抽取与词条抽取相互独立 ─────────────────────── */
  byId['stage-scope'] && (byId['stage-scope'].value = 'act');
  setScope(['act']);
  const r1 = sandbox.randomStage();
  check('随机关卡（活动范围）', r1 && STAGES[r1].k === 'act' && byId['stage-code'].value === r1, r1);

  modeBtns[1].click();
  await delay(900);
  check('抽词条不改变关卡', byId['stage-code'].value === r1);
  check('抽词条更新卡片', byId.cards.children.length === 3);

  const r2 = sandbox.randomStage();
  check('抽关卡不改变词条', byId.cards.children.length === 3, r2);

  /* ── 8) box 下的可用干员（按真实 box 过滤，不再是 440 全图鉴） ── */
  const ES = vm.runInContext('ENTRIES', sandbox);
  const POOL = vm.runInContext('POOL', sandbox);
  const availOf = (h) => [...h.matchAll(/<figcaption title="([^"]+)"/g)].map((x) => x[1]);

  sandbox.updateEligible([ES.find((e) => e.t === '禁用【狙击】职业')]);
  const sniperOk = POOL.filter((o) => o.p !== '狙击').length;
  check('禁用狙击：可用数正确', byId.eligible.innerHTML.includes('<b>' + sniperOk + '</b>'), 'expect ' + sniperOk);

  const availArr = availOf(byId.eligible.innerHTML);
  check(
    '禁用狙击：列表里没有能天使、银灰还在',
    !availArr.includes('能天使') && availArr.includes('银灰'),
    'count=' + availArr.length
  );

  sandbox.updateEligible([ES.find((e) => e.t === '禁用 6 星干员')]);
  check('禁用6星：银灰被排除', !availOf(byId.eligible.innerHTML).includes('银灰'));

  sandbox.updateEligible([ES.find((e) => e.t === '只能使用 3 星及以下干员')]);
  check('3星以下：仍有可用干员', byId.eligible.innerHTML.includes('<b>' + POOL.filter((o) => o.s <= 3).length + '</b>'));

  /* ── 9) 编队上限 13 与"不抽到无人可用" ─────────────────── */
  const allowedFn = vm.runInContext('stageAllowed', sandbox);
  check('编队上限类词条不再被误过滤', ES.filter((e) => e.t.includes('编队上限')).every(allowedFn));

  const eCount = vm.runInContext('eligibleCount', sandbox);
  let emptyCombos = 0;
  for (let i = 0; i < 200; i++) if (eCount(sandbox.pick(5)) < 1) emptyCombos++;
  check('抽 200 组五连都留得下人', emptyCombos === 0, '空组=' + emptyCombos);

  /* ── 10) A 一键开局：有关卡＋出卡片 ────────────────────── */
  byId['oneclick'].click();
  await delay(900);
  check(
    '一键开局：有关卡且有卡片',
    !!byId['stage-code'].value && !!STAGES[byId['stage-code'].value] && byId.cards.children.length >= 1,
    'stage=' + byId['stage-code'].value + ' cards=' + byId.cards.children.length
  );

  /* 2026-12-14 修复：以前「开一局」只在没选关时才随机关卡，已有关卡时只重随词条。
     回归点——每次都调 randomStage（用桩计次，避免撞上随机选回同一关而误报）。 */
  const _origRandomStage = sandbox.randomStage;
  let _rsCalls = 0;
  sandbox.randomStage = () => { _rsCalls++; return _origRandomStage(); };
  byId['oneclick'].click();
  await delay(900);
  sandbox.randomStage = _origRandomStage;
  check('再点开一局：关卡也会重随', _rsCalls === 1, 'randomStage 调用 ' + _rsCalls + ' 次');

  /* ── 11) D 关卡输入防呆 ───────────────────────────────── */
  byId['stage-code'].value = 'X-99';
  byId['stage-code'].fire('change');
  check(
    '无效关卡代码：红字提示＋输入框标红',
    byId['stage-result'].innerHTML.includes('没有这个关卡代码') && byId['stage-code'].classList.contains('bad'),
    'html=' + byId['stage-result'].innerHTML.slice(0, 40)
  );

  byId['stage-code'].value = '1-7';
  byId['stage-code'].fire('change');
  check(
    '改回有效代码：红字与标红消失',
    !byId['stage-result'].innerHTML.includes('没有这个关卡代码') && !byId['stage-code'].classList.contains('bad')
  );

  /* ── 12) G 重抽拆语义：只换关卡、词条数不变 ────────────── */
  const cardsBefore = byId.cards.children.length;
  let stageChanged = false;
  for (let i = 0; i < 8 && !stageChanged; i++) {
    const prev = byId['stage-code'].value;
    byId['redraw-stage'].click();
    if (byId['stage-code'].value !== prev) stageChanged = true;
    if (byId.cards.children.length !== cardsBefore) break;
  }
  check(
    '重抽关卡：确实换了关、词条数不变',
    stageChanged && byId.cards.children.length === cardsBefore && !!STAGES[byId['stage-code'].value],
    'cards ' + cardsBefore + '→' + byId.cards.children.length
  );

  /* ── 13) 结果横幅：关卡／词条数／可用人数三样都在 ──────── */
  const banner = byId.summary.textContent;
  check(
    '结果横幅含「关卡／N 条词条／剩 M 人」',
    /^本局：.+／ \d+ 条词条 ／ 剩 \d+ 人可玩/.test(banner),
    banner.slice(0, 60)
  );

  /* ── 14) 机制类词条折算 ───────────────────────────────── */
  const mProf = ES.find((e) => e.t === '每个职业最多编入 1 名干员');
  sandbox.render([mProf], false);
  const b1 = byId.summary.textContent;
  /* 契约：该词条把编队上限折成「可用干员的职业种类数」，且恒 ≤ 8。
     ⚠ 不能断言等于 8 —— 剩余干员的职业数可能不足 8，而抽签是随机的。
     2026-12-12 CI 首跑就挂在这里：本地 box 325 抽到职业齐全（=8），
     CI 里 box 443 全图鉴抽到 OS-EX-8 只剩 15 人 / 7 个职业 → 算出 7，断言 8 直接失败。 */
  const _capM = b1.match(/有效编队 ≤ (\d+)/);
  const _capN = _capM ? Number(_capM[1]) : NaN;
  check(
    '「每个职业至多 1 人」折成有效编队 ≤ 8 且 ≥ 1',
    Number.isFinite(_capN) && _capN >= 1 && _capN <= 8,
    b1.slice(0, 90)
  );
  check(
    '含机制词条时档位标「人数维度」＋另列机制条数',
    /人数维度/.test(b1) && /机制 1 条/.test(b1),
    b1.slice(0, 90)
  );

  const mAssist = ES.find((e) => e.t === '不得携带助战干员');
  sandbox.render([mAssist], false);
  check('「不带助战」折成有效编队 ≤ 12', /有效编队 ≤ 12/.test(byId.summary.textContent), byId.summary.textContent.slice(0, 90));

  const pure = ES.find((e) => e.t === '禁用【狙击】职业');
  sandbox.render([pure], false);
  check(
    '纯筛人词条：不标人数维度、仍是编队上限 13',
    !/人数维度/.test(byId.summary.textContent) && /编队上限 13/.test(byId.summary.textContent),
    byId.summary.textContent.slice(0, 90)
  );

  /* ── 15) 空星与实星分色 ───────────────────────────────── */
  const lv2 = ES.find((e) => e.lv === 2);
  sandbox.render([lv2], false);
  /* 桩的 innerHTML 在 appendChild 时不会回填父节点，卡片内容要去 children[0] 里读 */
  check(
    '空星单独用 <i> 承载（与实星分色）',
    /<b>★+<\/b><i>☆+<\/i>/.test(byId.cards.children[0].innerHTML),
    'lv2=' + (lv2 && lv2.t)
  );

  /* ── 收尾 ─────────────────────────────────────────────── */
  assert.deepEqual(fails, [], `失败 ${fails.length} 项：\n` + fails.join('\n'));
  /* 源码里 check( 调用点是 31 处；「模式切换」那一项内部循环 4 次，故运行时共 34 项。 */
  assert.equal(pass, 34, `运行断言总数应为 34（31 个调用点，模式切换循环 4 次），实际 ${pass}`);
});
