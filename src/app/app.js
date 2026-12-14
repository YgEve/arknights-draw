





let mode = 1;
let current = [];

/* ── 关卡配置：只影响"抽不抽得到"和"难度加减"，不做关卡自动识别 ── */
const STAGE = { code:"", high:true, air:false, dot:false, deploy:12 };
const SQUAD_MAX = 13;   /* 编队上限：自有 12 + 好友支援 1 */

/* 地图缩略：* 近远都能放 / ~ 仅远程 / - 仅近战 / . 不可部署 */
function mapHtml(m){
  if(!m) return "";
  const rows = m.split("/");
  const w = rows[0].length;
  const cells = rows.join("").split("").map(ch => {
    const cls = ch === "*" ? "all" : ch === "~" ? "rng" : ch === "-" ? "mel" : "non";
    return '<i class="' + cls + '"></i>';
  }).join("");
  return '<div class="minimap" style="grid-template-columns:repeat(' + w + ',11px)">' + cells + '</div>';
}

function readStage(){
  STAGE.code = (stageCode.value || "").trim();
  STAGE.high = stageHigh.checked;
  STAGE.air = stageAir.checked;
  STAGE.dot = stageDot.checked;
  STAGE.deploy = Math.max(1, Math.min(12, Number(stageDeploy.value) || 12));
  updateStageHint();
  const picked = STAGES[STAGE.code];
  if(picked){
    /* 地图降级：只有磁盘上真有图（build 已按文件过滤 MAPIDS）才渲染 <img>；
       否则给文字占位，绝不出现破图。磨难关（tough_*）本就没有预览图，属游戏特性，单独判定。 */
    const mid = MAPIDS[picked.c];
    const isTough = /\(磨难\)$/.test(picked.c);
    const missBlock = '<div class="mapmiss">此关暂无预览图'
      + (isTough ? ' · 磨难版布局与标准版不同' : '') + '</div>';
    let mapBlock;
    if(mid){
      const src = REMOTE ? remoteUrl('map', mid) : 'maps/' + mid;
      const note = isTough ? '<div class="mapnote">磨难版：布局与标准版不同，此为<strong>标准版</strong>预览图</div>' : '';
      /* PWA：先给占位块，拉成功再换成 <img>。绝不先渲染无 src 的 <img>（会显示破图图标）。 */
      mapBlock = (REMOTE
          ? '<div class="mapmiss" data-tier="eager" data-remote="' + src + '" data-kind="map" data-name="' + picked.n + ' 地图">地图加载中…</div>'
          : '<img class="mapimg" src="' + src + '" alt="' + picked.n + ' 地图">')
        + note;
    } else if(isTough){
      mapBlock = missBlock;
    } else {
      mapBlock = picked.m ? mapHtml(picked.m) : missBlock;
    }
    const ens = (picked.e || "").split("、").filter(Boolean);
    const enemyBlock = ens.length
      ? '<div class="enemies"><span class="ensLabel">敌人</span>' + ens.map(n => {
          const a = ENEMY_AV[n];
          const rsrc = a ? "" : remoteUrl('enemy', enemyKeyOf(n));
          const color = nameColor(n);
          const pic = a ? '<img src="' + a + '" alt="' + n + '">'
                    : rsrc ? '<span class="ech" data-tier="eager" data-remote="' + rsrc + '" data-kind="enemy" data-name="' + n + '" style="background:' + color + '">' + n.slice(0,1) + '</span>'
                    : '<span class="ech" style="background:' + color + '">' + n.slice(0,1) + '</span>';
          return '<span class="enemy">' + pic + '<b>' + n + '</b></span>';
        }).join("") + '</div>'
      : '';
    stageResult.innerHTML = '已选关卡 ' + picked.c + '「' + picked.n + '」'
      + enemyBlock + mapBlock;
  } else {
    /* D：输错了要当场说，不能给一片空白 */
    stageResult.innerHTML = STAGE.code
      ? '<span class="badcode">没有这个关卡代码：' + esc(STAGE.code)
        + '　——点「随机关卡」，或输入形如 1-7 / H8-4 的代码</span>'
      : "";
  }
  stageCode.classList.toggle("bad", !!STAGE.code && !picked);
  stageResult.classList.toggle("show", !!picked || (!!STAGE.code && !picked));
}

function lvOf(e){
  let lv = e.lv; const notes = [];
  if(e.dyn === "sniper" && STAGE.air){ lv = Math.min(5, lv + 1); notes.push("空中单位"); }
  if(e.dyn === "heal" && STAGE.dot){ lv = Math.min(5, lv + 1); notes.push("持续掉血"); }
  if(e.dyn === "close" && STAGE.air){ lv = Math.min(5, lv + 1); notes.push("空中单位"); }
  return { lv, notes };
}

function stageAllowed(e){
  if(e.req === "high" && !STAGE.high) return false;
  if(e.cap && e.cap >= SQUAD_MAX) return false;
  return true;
}

function updateStageHint(){
  const parts = [];
  if(!STAGE.high) parts.push("本关放不了远程位 → 跳过「只能使用远程位」");
  const extra = [];
  if(STAGE.air) extra.push("有空中单位：禁用狙击 / 只能近战位 难度 +1");
  if(STAGE.dot) extra.push("持续掉血：禁用医疗 / 不用回血 难度 +1");
  const s = STAGES[STAGE.code];
  const head = s ? `关卡 ${s.c}「${s.n}」：远程位 ${s.h} 格 / 近战位 ${s.l} 格 / 部署位 ${s.d}${s.a ? " / 有空中单位" : ""}${s.t ? " / 持续掉血" : ""}` : "";
  const txt = [head, parts.join("；"), extra.join("；")].filter(Boolean).join("　|　");
  /* 代码输错时不写「默认常规图」——下面的红字已经说了，别同屏打架 */
  stageHint.textContent = txt || (STAGE.code ? "" : "默认常规图：全部词条可选。");
}

/* 输入关卡代码后自动带出地形特征（数据来自游戏数据包，2026-12-01 版） */
function autoFillFromStage(code){
  const s = STAGES[code];
  if(!s) return;
  stageHigh.checked = s.h > 0;
  stageAir.checked = s.a === 1;
  stageDot.checked = s.t === 1;
  stageDeploy.value = String(s.d);
  readStage();
}

const minKeepSel = $("min-keep");
/* 硬核词条改成逐条勾选：默认一条都不进池，可单独挑（2026-12-02 主人要求「可单独选择」） */
const hardBox = $("hard-list");
const hardSet = new Set();
const hardEntries = ENTRIES.filter(e => e.hard);
const hardCountEl = $("hard-count");
function syncHard(){
  if(hardCountEl) hardCountEl.textContent = "已选 " + hardSet.size + " / " + hardEntries.length;
}
function buildHardList(){
  if(!hardBox) return;
  hardBox.innerHTML = "";
  for(const e of hardEntries){
    const lab = document.createElement("label");
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = hardSet.has(e.t);
    cb.addEventListener("change", () => {
      if(cb.checked) hardSet.add(e.t); else hardSet.delete(e.t);
      syncHard(); draw(mode);
    });
    const sp = document.createElement("span");
    sp.textContent = e.t;
    lab.appendChild(cb); lab.appendChild(sp);
    hardBox.appendChild(lab);
  }
  syncHard();
}
function hardOn(){ return hardSet.size > 0; }
buildHardList();
{
  const all = $("hard-all"), none = $("hard-none");
  if(all) all.addEventListener("click", ev => { ev.preventDefault(); hardEntries.forEach(e => hardSet.add(e.t)); buildHardList(); draw(mode); });
  if(none) none.addEventListener("click", ev => { ev.preventDefault(); hardSet.clear(); buildHardList(); draw(mode); });
}
/* 抽签时要保住的可用干员下限：由下拉选（默认 6，选 1 = 不设限） */
function minKeep(){
  const v = Number(minKeepSel && minKeepSel.value);
  return Number.isFinite(v) && v > 0 ? v : 6;
}
/* 阵营与种族同属「限制可用人群」，同一局只出一个，避免交集为空 */
const PEOPLE_CATS = { "阵营": 1, "种族": 1 };

function pick(n){
  const used = new Set();
  const usedPeople = { v: false };
  const out = [];
  const pool = ENTRIES.filter(e => stageAllowed(e) && (!e.hard || hardSet.has(e.t)));
  // 洗牌
  for(let i=pool.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[pool[i],pool[j]]=[pool[j],pool[i]];}
  for(const e of pool){
    if(out.length>=n) break;
    if(used.has(e.cat)) continue;
    if(PEOPLE_CATS[e.cat] && usedPeople.v) continue;
    if(roster.length && eligibleCount([...out, e]) < 1) continue;   // 硬底线：至少留得下人
    out.push(e); used.add(e.cat); if(PEOPLE_CATS[e.cat]) usedPeople.v = true;
  }
  // 类不够时放宽（同样保证留得下人）
  if(out.length<n){
    for(const e of pool){
      if(out.length>=n) break;
      if(out.includes(e)) continue;
      if(roster.length && eligibleCount([...out, e]) < 1) continue;
      out.push(e);
    }
  }
  return out;
}


/* ══ 主人真实 box（唯一真源 config/box.json，由 build 注入 globalThis.__BOX__）══════
   注意：BOX 是"主人拥有的"，POOL 是"OPS ∩ BOX"，所有筛选都走 POOL。
   构建顺序：config/box.json → 缺则 config/box.example.json → 都缺则取全图鉴。 */
OPS.push({"n":"莫菲丝","p":"术师","s":6,"f":"维多利亚","pos":"远程位","x":"女","sub":"塑灵术师","nat":"维多利亚","race":"佩洛","blk":1,"cost":19},{"n":"罗兰","p":"狙击","s":5,"f":"维多利亚","pos":"远程位","x":"男","sub":"阵地射手","nat":"维多利亚","race":"卡特斯","blk":1,"cost":8},{"n":"初旬","p":"医疗","s":5,"f":"维多利亚","pos":"远程位","x":"女","sub":"咒愈师","nat":"维多利亚","race":"萨卡兹","blk":1,"cost":17});
AVATARS["莫菲丝"] = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAkGBwgHBgkIBwgKCgkLDRYPDQwMDRsUFRAWIB0iIiAdHx8kKDQsJCYxJx8fLT0tMTU3Ojo6Iys/RD84QzQ5Ojf/2wBDAQoKCg0MDRoPDxo3JR8lNzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzf/wAARCABAAEADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDgNSv7qC9kjil2oMYG0HsPaq39q3v/AD2/8cX/AAo1j/kIzf8AAf5CqdddSpNTaTe5LbuXP7Vvf+e3/ji/4Uf2re/89v8Axxf8K1tK8DeJNY0+K/07TfOtZs7JPPjXOCQeCwPUGuivPhJrMOjW91ayfaL9yvm2O1E8rIOf3hfBwcDj1rP20/5n94XZw/8Aat7/AM9v/HF/wo/tW9/57f8Aji/4V3Fj8JNZn0e5ubuT7NfxlvJstqP5uACPnD4XJyOemK53VfA3iTR9Plv9R03ybWHG+Tz42xkgDgMT1Io9tP8Amf3hdmT/AGre/wDPb/xxf8Ks6bf3U97HHLLuQ5yNoHY+1ZVXNH/5CMP/AAL+RrSnUm5pNvcE3cNY/wCQjN/wH+QqnVzWP+QjN/wH+QqnUVf4kvVg9z0H4Urf63qEukvreqWlnb2zSxpaXGzB3r6gjHzE16bqEtpJp0eltf8AiaJ7dgDd29lcGWQrkcuIiGB9R14ryb4Ua9pnh/Xrq61e5+zwvaGNW8tny29TjCgnoDXodhrGh69q4tNM8Z60bm4ZmjgjjCqOCxALQ8AAHqe1YsEa2my2kWny6Yt/4mme5YgXVzZXHmxlgBw5iAUDrk9Mk15n8Vlv9Ev4tJTW9Uu7O4tllkS8uN+TvPoAMfKDXbX2s6FoerG11LxprIuLZ1MkDoGU8BsErDyCCOhrz34sa9pniDXbW50i5+0Qx2ojZvLZMNuY4wwB6EUIbOJq5o//ACEYf+BfyNU6uaP/AMhGH/gX8jW1L+JH1QluGsf8hGb/AID/ACFU6uax/wAhGb/gP8hVOir/ABJerB7ntPw0v9ZbwlbLZ3uiRWduzxsbhZDIh3Fju+YD+LP0rX1v4iaXodk6yaha6pqGDsjsUITP+0dzAD8c+1fP9FZWC57/AOHPiPpWuWaRyXdvpmo4wyXQzGT/ALJyAR7Eg1Q+Jt9qMHhC6FzqOlz21yyxIILd1dzkHg+Yw6AmvD6KLBcKuaP/AMhGH/gX8jVOrmj/APIRh/4F/I1rS/iR9UC3DWP+QjN/wH+QqnXY0V2SwnNJvm3LcDjqK7mxsp7+4EFqqGQgkB5FQce7ECuiu/BF7a6ct1LPEsjQeb5bSRgE5OVDb+eMHIGOcfXKWGjF2cxcnmeSUV7Hp3gR7ryVnv8Ay3k5PlxBlXO3GSzqT94dBWB4g0saPf8A2UStKPLVw7Kq5B6Y2swxj3pRw8JOyl+Acnmed1c0f/kIw/8AAv5GuloraOE5ZJ82w1A//9k=";
AVATARS["罗兰"] = "data:image/jpeg;base64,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";
AVATARS["初旬"] = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAkGBwgHBgkIBwgKCgkLDRYPDQwMDRsUFRAWIB0iIiAdHx8kKDQsJCYxJx8fLT0tMTU3Ojo6Iys/RD84QzQ5Ojf/2wBDAQoKCg0MDRoPDxo3JR8lNzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzf/wAARCABAAEADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDjtd1nULTVZ4Le42RrtwuxTjKg9xVD/hIdV/5+v/Iaf4UeJv8AkOXP/Af/AEEVl1aSsctOnBwTaWxqf8JDqv8Az9f+Q0/wo/4SHVf+fr/yGn+FafgDwzaeKdVksrrUPshWMuiKuWlPtnjjqfb8xc0bwDLeeJNQ0TUtRjsJbNN/mGMOsgJGMfMOoOaNDT2UP5UYH/CQ6r/z9f8AkNP8KP8AhIdV/wCfr/yGn+FeiS/BqKLBl8TImem6zAz/AORKwfG3w8XwtosepLq4vBJMsQQW+zqCc53H0o0D2MP5Ucz/AMJDqv8Az9f+Q0/wq/oWs6hd6rBBcXG+Nt2V2KM4UnsK5ytTwz/yHLb/AIF/6CaGlYzqU4KDaS2DxN/yHLn/AID/AOgisutTxN/yHLn/AID/AOgisuhbF0vgj6HrHw08QaC39laVF4d87V1yGvFt4srySXL/AHsAHrWd8YorB9bgh0myjSSAYvZYIAq+ZIQVDMBy2ATz6/Wup+EMehWmk2ptnVtXvo5HmDHLqqNjH+yvT6/hxZ1PUtN1ub+w9DuVtbqTVSmoWqwAPMqNmRiewIXO7vwOKXU26GF8e2AXQ4x/03P/AKLp3xH+X4U+HF97Uf8AkBqyvjnfpP4gsrJDk21vuf2Zz0/IA/jWp8UPk+G3hyP3g/SFqOwjyKtTwz/yHLb/AIF/6Cay61PDP/Ictv8AgX/oJpvYyq/BL0DxN/yHLn/gP/oIrLrU8Tf8hy5/4D/6CKy6FsFL4I+h2/wgvrTT/FjTX91BbRfZXXzJ5Ai5yvGTXS+GfEnhbRNS8UanPKX1Frudo2BDCaMyEqIiPU4z+B6CvI6KLGlz0zw7pnhvxnHea14n1VrTUJLtt8f2qONSuAVwGGcAfL17U/4v+INJvbLTdH0e5iuEtm3s0LbkQBdqqGHB715hRRYLhWp4Z/5Dlt/wL/0E1l1qeGf+Q5bf8C/9BND2M6vwS9A8Tf8AIcuf+A/+gisuvUKKnmOOOL5YpWPL6K9c0mxXULswvKYlEbyFlTccKpPTI9K2rvwvBawNM+oMUVSSfLjHIGSuPNzkegFHMaxxEpK6j+J4TRXuNj4SuriJZJplh3xlwghkdxyQNwC8ZIPf8KydUsJNNujbTOjuFBO0MMZ7EMAf0o5geJlFXcfxPJK1PDP/ACHLb/gX/oJrvKKOYyli+aLVj//Z";
let BOX = new Set(globalThis.__BOX__ ?? []);
let POOL = OPS.filter(o => BOX.has(o.n));

/* ══ 图片源：本地内联（默认）／PWA 运行时拉取 ══════════════════════════
   本地版：AVATARS/ENEMY_AV 是 base64，MAPIDS 值带扩展名 → 直接 <img src>
   PWA 版：三者为空或裸 id，由 build 注入 __REMOTE_IMG__ → 运行时拉 + Cache API
   两者共用同一份 app.js，靠 REMOTE 是否存在分流，互不影响。 */
const REMOTE = (typeof globalThis.__REMOTE_IMG__ === 'object' && globalThis.__REMOTE_IMG__) || null;
const remoteUrl = (kind, id) => (REMOTE && REMOTE[kind] && id) ? REMOTE[kind] + id + '.png' : '';
const charIdOf = (n) => (REMOTE && REMOTE.charIds && REMOTE.charIds[n]) || '';
const enemyKeyOf = (n) => (REMOTE && REMOTE.enemyKeys && REMOTE.enemyKeys[n]) || '';
/* ══ box 接入结束 ══════════════════════════════════════════════════════ */

/* 每条词条单独限制后还剩多少干员（机制类为 null）—— 星级与界面都读它 */
const POP = new Map();
for(const e of ENTRIES){
  const r0 = ENTRY_RULES[e.t];
  if(!r0){ POP.set(e.t, null); continue; }
  let c0 = 0;
  for(const op of POOL) if(opMatches(op, r0)) c0++;
  POP.set(e.t, c0);
}

/* 反复抽，直到满足「可用干员下限」；抽不到就交回最后一次（保证总能出签） */
function pickSatisfying(n){
  const min = minKeep();
  let last = null;
  for(let t = 0; t < 60; t++){
    last = pick(n);
    if(!roster.length || eligibleCount(last) >= min) return last;
  }
  return last;
}

/* 按已导入名单算：满足全部可筛词条的干员数 */
function eligibleCount(list){
  const rules = list.map(e => ENTRY_RULES[e.t]).filter(Boolean);
  if(!rules.length) return roster.length;
  let c = 0;
  for(const name of roster){
    const op = OPBY.get(name);
    if(op && rules.every(r => opMatches(op, r))) c++;
  }
  return c;
}

/* 机制类词条里能折成「最多能上几个人」的：编队上限词条的 cap ／ 每职业至多 1 人 ／ 不带助战。
   折不进去的（禁技能、不得撤退、零阵亡…）不改人数，只按条数另列。 */
function effCap(list, okOps){
  let cap = SQUAD_MAX;
  for(const e of list){
    if(e.cap) cap = Math.min(cap, e.cap);
    if(e.t === "不得携带助战干员") cap = Math.min(cap, SQUAD_MAX - 1);
    if(e.t === "每个职业最多编入 1 名干员"){
      /* 每个职业只能上 1 个 ⇒ 上限＝可用干员覆盖到的职业数（全图鉴是 8） */
      const profs = new Set((okOps || POOL).map(o => o.p));
      cap = Math.min(cap, Math.max(1, profs.size));
    }
  }
  return Math.max(1, Math.min(SQUAD_MAX, cap));
}

function render(list, save){
  current = list;
  stageCards.innerHTML = "";
  emptyTip.style.display = "none";
  // 本局边际：按抽取顺序累加，每加一条又排掉多少人（独立杀伤力在组合里会误导）
  const margins = new Map();
  { const walked = []; let prevCnt = POOL.length;
    for (const e of list) { walked.push(e); const c = eligibleCount(walked); margins.set(e, prevCnt - c); prevCnt = c; } }
  list.forEach((e,i)=>{
    const { lv, notes } = lvOf(e);
    const pop = POP.get(e.t);
    const mg = margins.get(e) || 0;
    const popTxt = (pop == null ? "机制类" : "剩 " + pop + " 人") + (mg ? "（本局 −" + mg + "）" : "");
    const div = document.createElement("div");
    div.className = "card";
    div.style.animationDelay = (i*80)+"ms";
    div.innerHTML = `
      <div class="top">
        <span class="tag">${e.cat}</span>
        <span class="diff">${popTxt} ｜ 难度 <b>${"★".repeat(lv)}</b><i>${"☆".repeat(Math.max(0, 5-lv))}</i>${notes.length ? "　＋本关修正：" + notes.join("、") : ""}</span>
      </div>
      <h3>${e.t}</h3>
      <p>${e.d}</p>`;
    stageCards.appendChild(div);
  });
  redrawBtn.disabled = false;
  copyBtn.disabled = false;
  const rules = list.map(e => ENTRY_RULES[e.t]).filter(Boolean);
  const okOps = POOL.filter(op => rules.every(r => opMatches(op, r)));
  const okNow = okOps.length;
  /* 机制类词条不进 ENTRY_RULES（不筛人），但有几条能折成「最多能上几个人」——只折有数字依据的 */
  const mechList = list.filter(e => !ENTRY_RULES[e.t]);
  const mech = mechList.length;
  const mechLv = mechList.reduce((a, e) => Math.max(a, e.lv || 0), 0);
  const eff = effCap(list, okOps);
  const R2 = okNow / eff;
  const label = R2 >= 3 ? "轻松局" : R2 >= 2 ? "标准局" : R2 >= 1.3 ? "硬核局" : R2 >= 1 ? "自虐局" : "地狱局（凑不满队）";
  const capTxt = eff < SQUAD_MAX ? `有效编队 ≤ ${eff}` : `编队上限 ${SQUAD_MAX}`;
  /* 有机制词条时不冒充「轻松」：档位标明只反映人数维度，机制强度另列 */
  const dimTxt = mech ? `人数维度 ${label}` : label;
  const mechTxt = mech ? ` ／ 机制 ${mech} 条（${"★".repeat(Math.max(1, mechLv))}）` : "";
  /* G：结果横幅——一局看这一行就够 */
  const st = STAGE.code && STAGES[STAGE.code];
  const stageTxt = st ? STAGE.code + "「" + st.n + "」" : "未指定关卡";
  summaryEl.textContent = `本局：${stageTxt} ／ ${list.length} 条词条 ／ 剩 ${okNow} 人可玩 ／ ${capTxt} → ${dimTxt}${mechTxt}`;
  summaryEl.classList.add("show");
  if(save) saveHistory(list);
  if(save) updateEligible(list);
}

function draw(n){
  modeBtns.forEach(b=>b.disabled=true);
  redrawBtn.disabled = true;
  copyBtn.disabled = true;
  let ticks = 0;
  const timer = setInterval(()=>{
    try{ render(pickSatisfying(n), false); }catch(e){ console.error(e); }
    if(++ticks >= 6){
      clearInterval(timer);
      try{ render(pickSatisfying(n), true); }catch(e){ console.error(e); }
      // 无论历史记录写没写成，按钮必须恢复可点
      modeBtns.forEach(b=>b.disabled=false);
      finishRender();
      scrollToResult();
    }
  }, 70);
}

function finishRender(){
  redrawBtn.disabled = false;
  copyBtn.disabled = false;
  modeBtns.forEach(b=>b.disabled=false);
}

/* 抽完结果若在视口外就滚过去——「一步出结果」得真的看得见结果。
   DOM stub 里没有 window，先早退，别让测试跟着炸。 */
function scrollToResult(){
  if(typeof window === "undefined") return;
  try{
    const el = $("cards");
    if(!el || !el.children.length) return;
    const r = el.getBoundingClientRect();
    const vh = window.innerHeight || (document.documentElement && document.documentElement.clientHeight) || 0;
    if(r.top >= 0 && r.bottom <= vh) return;
    /* 让卡片落在视口下半 —— 上面还留着地图，别把刚抽到的关卡顶出屏幕 */
    const y = (window.scrollY || window.pageYOffset || 0) + r.top - Math.round(vh * 0.45);
    window.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
  }catch(e){}
}

/* localStorage 在 file:// 或被浏览器限制时可能直接抛错，统一兜住 */
const LS = {
  get(k){ try { return localStorage.getItem(k); } catch(e){ return null; } },
  set(k,v){ try { localStorage.setItem(k,v); return true; } catch(e){ return false; } },
  del(k){ try { localStorage.removeItem(k); } catch(e){} }
};

function saveHistory(list){
  if(ticks.isDrawing) return;
  const key = "arknights_draw_history";
  let h = [];
  try{ h = JSON.parse(LS.get(key)||"[]"); }catch(e){ h=[]; }
  h.unshift({time:new Date().toLocaleString("zh-CN"),items:list.map(e=>e.t)});
  h = h.slice(0,20);
  if(!LS.set(key, JSON.stringify(h))) toast("浏览器不允许存历史，本次不记录");
  renderHistory();
}

const ticks = {isDrawing:false};

function renderHistory(){
  let h = [];
  try{ h = JSON.parse(LS.get("arknights_draw_history")||"[]"); }catch(e){}
  histList.innerHTML = h.map(r=>`<li>${r.time} — <span>${r.items.join(" / ")}</span></li>`).join("") || "<li>还没有记录</li>";
}

const MODE_NAME = {1:"单抽（1 条）", 3:"三连（3 条）", 5:"地狱（5 条）"};
function syncModeLabel(){
  const el = $("mode-label");
  if(el) el.textContent = MODE_NAME[mode] || (mode + " 条");
}
modeBtns.forEach(b=>b.addEventListener("click",()=>{
  mode = Number(b.dataset.mode);
  modeBtns.forEach(x=>x.classList.remove("primary"));
  b.classList.add("primary");
  syncModeLabel();
  draw(mode);
}));
redrawBtn.addEventListener("click",()=>draw(mode));
/* G：重抽拆语义——#redraw 只重抽词条，这个只换关卡（词条留着，只按新关卡重算难度） */
const redrawStageBtn = $("redraw-stage");
if(redrawStageBtn) redrawStageBtn.addEventListener("click", ()=>{
  if(!randomStage()) return;
  render(current.length ? current : pickSatisfying(mode), false);
});
/* A：一键开局——每次都重新随机关卡（没勾范围就算了，别抽半局），再按当前模式抽词条 */
const oneClickBtn = $("oneclick");
if(oneClickBtn) oneClickBtn.addEventListener("click", ()=>{
  if(!randomStage()) return;
  draw(mode);
});
copyBtn.addEventListener("click",()=>{
  const text = "【本局自限】" + (STAGE.code ? "　关卡：" + STAGE.code : "") + "\n" + current.map((e,i)=>`${i+1}. ${e.t} —— ${e.d}`).join("\n");
  navigator.clipboard?.writeText(text).then(
    ()=>toast("已复制"),
    ()=>toast("复制失败，请手动选中")
  );
});
clearBtn.addEventListener("click",()=>{
  LS.del("arknights_draw_history");
  renderHistory();
  toast("记录已清空");
});
function toast(msg){
  const t = $("toast");
  t.textContent = msg; t.classList.add("show");
  setTimeout(()=>t.classList.remove("show"), 1400);
}
[stageCode, stageHigh, stageAir, stageDot, stageDeploy].forEach(el=>{
  el.addEventListener("change", readStage);
  el.addEventListener("input", readStage);
});
/* 随机抽一个关卡（与词条抽取相互独立） */
function randomStage(){
  const sel = [...document.querySelectorAll('#stage-scope-chips input.scope:checked')].map(i => i.value);
  if(!sel.length){ toast("请至少勾选一个关卡范围"); return null; }
  const pool = Object.keys(STAGES).filter(c => sel.includes(STAGES[c].k));
  if(!pool.length){ toast("该范围没有关卡"); return null; }
  const c = pool[Math.floor(Math.random()*pool.length)];
  stageCode.value = c;
  autoFillFromStage(c);
  toast(`抽到关卡 ${c}「${STAGES[c].n}」`);
  return c;
}

stageRandom.addEventListener("click", randomStage);
stageCode.addEventListener("change", ()=>autoFillFromStage(stageCode.value.trim()));

/* ── 干员池：默认按全图鉴处理（主人 2026-12-01：「不用考虑我有没有了…默认我全图鉴好了」） ── */
const OPBY = new Map(OPS.map(o => [o.n, o]));
const roster = OPS.map(o => o.n);

function opMatches(op, r){
  if(r.p && !r.p.includes(op.p)) return false;
  if(r.xp && r.xp.includes(op.p)) return false;
  if(r.f && !r.f.includes(op.f)) return false;
  if(r.xf && r.xf.includes(op.f)) return false;
  if(r.smax && op.s > r.smax) return false;
  if(r.smin && op.s < r.smin) return false;
  if(r.pos && op.pos !== r.pos) return false;
  if(r.x && op.x !== r.x) return false;
  /* 2026-12-01 新增四组维度：子职业 / 种族 / 阻挡 / 费用 */
  if(r.sub && !r.sub.includes(op.sub)) return false;
  if(r.xsub && r.xsub.includes(op.sub)) return false;
  if(r.race && !r.race.includes(op.race)) return false;
  if(r.xrace && r.xrace.includes(op.race)) return false;
  if(r.blkMax && (op.blk == null || op.blk > r.blkMax)) return false;
  if(r.blkMin && (op.blk == null || op.blk < r.blkMin)) return false;
  if(r.costMax && (op.cost == null || op.cost > r.costMax)) return false;
  return true;
}

function updateEligible(list){
  const rules = list.map(e => ENTRY_RULES[e.t]).filter(Boolean);
  const notes = list.filter(e => !ENTRY_RULES[e.t]).map(e => e.t);
  const ok = POOL.filter(op => rules.every(r => opMatches(op, r)));
  const blocked = POOL.length - ok.length;
  let groups = "";
  if(ok.length){
    for(const s of [6,5,4,3,2,1]){
      const arr = ok.filter(o => o.s === s).sort((a,b)=>a.n.localeCompare(b.n, "zh"));
      if(!arr.length) continue;
      groups += '<details class="star-group"><summary>' + s + '★ · ' + arr.length + ' 名</summary><div class="grid">'
        + arr.map(o => {
            const src = (typeof AVATARS !== "undefined" && AVATARS[o.n]) || "";
            const rsrc = src ? "" : remoteUrl('avatar', charIdOf(o.n));
            const pic = src ? '<img src="' + src + '" loading="lazy" alt="' + o.n + '">'
                      : rsrc ? '<div class="noav" data-tier="prefetch" data-remote="' + rsrc + '" data-kind="avatar" data-name="' + o.n + '">' + o.n.slice(0,1) + '</div>'
                      : '<div class="noav">' + o.n.slice(0,1) + '</div>';
            return '<figure class="op">' + pic + '<figcaption title="' + o.n + '">' + o.n + '</figcaption></figure>';
          }).join("")
        + '</div></details>';
    }
  } else {
    groups = '<div class="list">一个都不剩（抽取时已尽量避开）</div>';
  }
  eligibleEl.innerHTML = '<h4>本局可用干员 <b>' + ok.length + '</b> 名'
    + ' <span style="color:#7d8794;font-size:12px">（你的 box ' + POOL.length + ' 名 · 被词条排除 ' + blocked + ' 名 · 编队上限 ' + SQUAD_MAX + '）</span></h4>'
    + groups
    + (notes.length ? '<div class="notes">另有不筛人的组队限制：' + notes.join("；") + '</div>' : "");
  eligibleEl.classList.add("show");
}

/* 关卡下拉候选 */
const stageListEl = $("stage-list");
Object.keys(STAGES).sort((a,b)=>{
  const pa = a.split(/[-(]/), pb = b.split(/[-(]/);
  const na = parseFloat(pa[0]+"."+(pa[1]||0)), nb = parseFloat(pb[0]+"."+(pb[1]||0));
  return (isNaN(na)||isNaN(nb)) ? a.localeCompare(b) : na - nb;
}).forEach(c=>{
  const o = document.createElement("option");
  o.value = c; o.label = STAGES[c].n;
  stageListEl.appendChild(o);
});

readStage();
renderHistory();

/* UI 防呆：关卡那 4 个控件默认跟着关卡走（只读），点「✎ 允许修改」才可动 */
(function(){
  try{
    const btn = document.getElementById('stage-edit');
    if(!btn) return;
    const fields = ['stage-high','stage-air','stage-dot','stage-deploy'].map(id=>document.getElementById(id)).filter(Boolean);
    let editable = false;
    function apply(){
      fields.forEach(el=>{ el.disabled = !editable; });
      btn.textContent = editable ? '🔒 锁定（用关卡自带属性）' : '✎ 允许修改';
    }
    btn.addEventListener('click', ()=>{ editable = !editable; apply(); });
    apply();
  }catch(e){}
})();

/* ══════════════════════════════════════════════════════════════════════
   PWA 运行时图片：Cache API + 按需加载 + PNG 魔数校验
   本地版不会走到这里（REMOTE 为 null，全部走内联 base64）。
   ══════════════════════════════════════════════════════════════════════ */
const IMG_CACHE = 'ak-img-v1';

function nameColor(name) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return 'hsl(' + (h % 360) + ',42%,32%)';
}

/* 上游若切回 Git LFS，raw 会返回文本指针 —— 校验 PNG 魔数，别把指针当图画 */
async function isPngBlob(blob) {
  try {
    const b = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
    return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47
        && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a;
  } catch (e) { return false; }
}

/* ── 加载优先级三档（显式，不挤在一个开关里）────────────────────────
   eager    必载：当关地图 + 当关敌人（≤8 张），抽到立刻拉，不等可见
   prefetch 预载：干员头像，视口外扩 300px 才拉，且**只在展开的分组里**
   skip     不载：收起的分组完全不建 <img>、不观察、不发请求；展开时才建
   ────────────────────────────────────────────────────────────────── */

/* 全局并发闸：一次展开 152 人的 5★ 组也只放 6 个请求同时在飞 */
const IMG_MAX_CONCURRENT = 6;
const IMG_STATS = { requested: 0, cached: 0, failed: 0, inflight: 0, peak: 0 };
let statsTimer = null;
function reportStats() {
  clearTimeout(statsTimer);
  statsTimer = setTimeout(() => {
    console.info('[img] 网络请求 ' + IMG_STATS.requested
      + ' · 缓存命中 ' + IMG_STATS.cached
      + ' · 失败 ' + IMG_STATS.failed
      + ' · 峰值并发 ' + IMG_STATS.peak);
  }, 1200);
}
let imgActive = 0;
const imgQueue = [];
function imgAcquire() {
  if (imgActive < IMG_MAX_CONCURRENT) { imgActive++; IMG_STATS.inflight = imgActive; if (imgActive > IMG_STATS.peak) IMG_STATS.peak = imgActive; return Promise.resolve(); }
  return new Promise((res) => imgQueue.push(res));
}
function imgRelease() {
  imgActive--;
  const next = imgQueue.shift();
  if (next) { imgActive++; if (imgActive > IMG_STATS.peak) IMG_STATS.peak = imgActive; next(); }
}

/* 返回 objectURL；任何失败都返回 ''，由调用方降级，绝不抛错 */
async function loadRemote(url) {
  if (!url) return '';
  try {
    if (typeof caches !== 'undefined') {
      const c = await caches.open(IMG_CACHE);
      const hit = await c.match(url);
      if (hit) {
        const b = await hit.blob();
        if (await isPngBlob(b)) { IMG_STATS.cached++; reportStats(); return URL.createObjectURL(b); }
      }
    }
  } catch (e) {}
  await imgAcquire();
  try {
    IMG_STATS.requested++;
    const r = await fetch(url, { mode: 'cors' });
    if (!r.ok) { IMG_STATS.failed++; return ''; }
    const b = await r.blob();
    if (!(await isPngBlob(b))) { IMG_STATS.failed++; return ''; }
    try {
      const c = await caches.open(IMG_CACHE);
      await c.put(url, new Response(b, { headers: { 'content-type': 'image/png' } }));
    } catch (e) {}
    return URL.createObjectURL(b);
  } catch (e) { IMG_STATS.failed++; return ''; }
  finally { imgRelease(); reportStats(); }
}

function fallbackFor(img) {
  const kind = img.getAttribute('data-fallback');
  const name = img.getAttribute('alt') || '';
  const span = document.createElement('span');
  if (kind === 'mapmiss') { span.className = 'mapmiss'; span.textContent = '此关暂无预览图'; }
  else if (kind === 'noav') { span.className = 'noav'; span.textContent = name.slice(0, 1); }
  else { span.className = 'ech'; span.style.background = nameColor(name); span.textContent = name.slice(0, 1); }
  return span;
}

/* 占位元素 → 拉成功才换成 <img>；失败就保留占位，永不出现破图图标 */
async function hydrateImg(el) {
  if (!el || el.dataset.done) return;
  el.dataset.done = '1';
  const url = el.getAttribute('data-remote');
  if (!url) return;
  const kind = el.getAttribute('data-kind') || 'avatar';
  const src = await loadRemote(url);
  if (!src) return; // 降级：占位留着
  const img = document.createElement('img');
  img.src = src;
  img.alt = el.getAttribute('data-name') || el.textContent || '';
  if (kind === 'map') img.className = 'mapimg';
  else if (kind === 'enemy') img.className = 'enemyimg';
  else img.loading = 'lazy';
  if (el.parentNode) el.parentNode.replaceChild(img, el);
}

/* 按优先级分层水合。收起的分组里连观察都不做 —— 展开时才建。 */
var imgObserver = null;
function hydrateWithin(root) {
  if (!root || !root.querySelectorAll) return;
  const els = [...root.querySelectorAll('[data-remote]')];
  if (!els.length) return;

  const eager = [], prefetch = [];
  for (const el of els) {
    if (el.dataset.done) continue;
    const tier = el.getAttribute('data-tier') || 'prefetch';
    if (tier === 'skip') continue;
    /* skip 档的实现：祖先 <details> 收着就完全跳过，不建 <img>、不观察、不发请求 */
    if (tier !== 'eager' && el.closest && el.closest('details:not([open])')) continue;
    (tier === 'eager' ? eager : prefetch).push(el);
  }

  // 必载：立刻拉，不等可见
  eager.forEach(hydrateImg);

  if (!prefetch.length) return;
  if (typeof IntersectionObserver === 'undefined') { prefetch.forEach(hydrateImg); return; }
  if (!imgObserver) {
    imgObserver = new IntersectionObserver((entries, ob) => {
      for (const e of entries) if (e.isIntersecting) { ob.unobserve(e.target); hydrateImg(e.target); }
    }, { rootMargin: '300px' }); // 预载：视口外扩 300px
  }
  prefetch.forEach((el) => imgObserver.observe(el));
}

/* 分组展开 → 把该组里的预载项接上（toggle 不冒泡，用捕获） */
try {
  document.addEventListener('toggle', (ev) => {
    const d = ev.target;
    if (d && d.tagName === 'DETAILS' && d.open) hydrateWithin(d);
  }, true);
} catch (e) {}

/* ══════════════════════════════════════════════════════════════════════
   BOX 面板：界面里改「我有什么干员」
   优先级：build 注入的 config/box.json ＞ localStorage ＞ 全图鉴全选
   ══════════════════════════════════════════════════════════════════════ */
const BOX_KEY = 'arknights-draw:box:v1';
const ALL_NAMES = () => OPS.map(o => o.n);
const ALL_SET = () => new Set(ALL_NAMES());

function loadInitialBox() {
  const injected = globalThis.__BOX__;
  const src = globalThis.__BOX_SRC__;
  /* 先看用户在界面里改过的（localStorage）；没有再拿 config/box.json 当种子；
     都没有就全图鉴全选。这样 box.json 不会每次刷新都把用户的修改压回去。 */
  try {
    const raw = localStorage.getItem(BOX_KEY);
    if (raw) {
      const j = JSON.parse(raw);
      if (j && Array.isArray(j.names)) return { names: new Set(j.names), from: '本地保存（界面里改过）' };
    }
  } catch (e) {}
  if (src === 'box.json' && Array.isArray(injected)) return { names: new Set(injected), from: 'config/box.json（初始值）' };
  /* box.example.json 只是示例模板，不当成「我的 box」——否则 clone 下来就不是全图鉴全选了 */
  return { names: ALL_SET(), from: '全图鉴（默认全选）' };
}

function saveBox() {
  try {
    localStorage.setItem(BOX_KEY, JSON.stringify({ v: 1, savedAt: new Date().toISOString(), names: [...BOX] }));
    return true;
  } catch (e) { return false; }
}

/* box 一变：POOL 立刻重算 + 界面同步 */
function applyBox(names, opts) {
  const valid = new Set(ALL_NAMES());
  const kept = [], dropped = [];
  for (const n of names) (valid.has(n) ? kept : dropped).push(n);
  BOX = new Set(kept);
  POOL = OPS.filter(o => BOX.has(o.n));
  if (!opts || opts.persist !== false) saveBox();
  updateBoxCount();
  if (current.length) render(current, false); else updateEligible([]);
  return { kept: kept.length, dropped };
}

function updateBoxCount() {
  const el = $('box-count');
  if (el) el.textContent = '你的 box ' + POOL.length + ' 名 / 全图鉴 ' + OPS.length + ' 名';
  const note = $('box-note');
  if (note) note.textContent = 'POOL = OPS ∩ BOX，抽签只用 POOL';
}

function splitNames(text) {
  return String(text).split(/[\s,，、;；\n\r]+/).map(s => s.trim()).filter(Boolean);
}

(function initBoxPanel() {
  const panel = $('boxpanel');
  if (!panel) return;

  const grid = $('box-grid');
  const search = $('box-search');
  const cand = $('box-cand');
  const paste = $('box-paste');
  const msg = $('box-msg');
  const unmatchedEl = $('box-unmatched');
  const fileInput = $('box-file');
  const drop = $('box-drop');

  const say = (t) => { if (msg) msg.textContent = t; };

  /* 惰性渲染标志：443 个 checkbox 推迟到面板首次展开才建（见本函数末尾） */
  let gridReady = false;

  /* 载入初始 box（含「默认全选」） */
  const init = loadInitialBox();
  BOX = new Set([...init.names].filter(n => ALL_NAMES().includes(n)));
  POOL = OPS.filter(o => BOX.has(o.n));
  updateBoxCount();
  const srcEl = $('box-source');
  if (srcEl) srcEl.textContent = '来源：' + init.from;

  /* —— 勾选网格 —— */
  function renderGrid() {
    if (!grid) return;
    grid.innerHTML = '';
    for (const op of OPS) {
      const lb = document.createElement('label');
      lb.className = 'boxitem';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = BOX.has(op.n);
      cb.addEventListener('change', () => {
        if (cb.checked) BOX.add(op.n); else BOX.delete(op.n);
        POOL = OPS.filter(o => BOX.has(o.n));
        saveBox(); updateBoxCount();
        if (current.length) render(current, false); else updateEligible([]);
      });
      lb.appendChild(cb);
      const sp = document.createElement('span');
      sp.textContent = op.n;
      lb.appendChild(sp);
      grid.appendChild(lb);
    }
  }

  /* —— 打字即选 —— */
  if (search) {
    search.addEventListener('input', () => {
      if (!cand) return;
      const q = search.value.trim();
      cand.innerHTML = '';
      if (!q) return;
      const hits = OPS.filter(o => o.n.includes(q) && !BOX.has(o.n)).slice(0, 12);
      if (!hits.length) { cand.textContent = '没有匹配的未拥有干员'; return; }
      for (const o of hits) {
        const b = document.createElement('a');
        b.href = '#'; b.className = 'chip'; b.textContent = o.n;
        b.addEventListener('click', (ev) => {
          ev.preventDefault();
          BOX.add(o.n); POOL = OPS.filter(x => BOX.has(x.n));
          saveBox(); updateBoxCount(); search.value = ''; cand.innerHTML = '';
          if (current.length) render(current, false); else updateEligible([]);
          if (gridReady) renderGrid();
        });
        cand.appendChild(b);
      }
    });
  }

  /* —— 批量粘贴 —— */
  const doMatch = () => {
    if (!paste) return;
    const names = splitNames(paste.value);
    if (!names.length) { say('没有识别到名字'); return; }
    const valid = new Set(ALL_NAMES());
    const hit = names.filter(n => valid.has(n));
    const miss = names.filter(n => !valid.has(n));
    BOX = new Set(hit); POOL = OPS.filter(o => BOX.has(o.n));
    saveBox(); updateBoxCount(); if (gridReady) renderGrid();
    if (current.length) render(current, false); else updateEligible([]);
    say('匹配 ' + hit.length + ' 个' + (miss.length ? '，未匹配 ' + miss.length + ' 个（见下方）' : ''));
    if (unmatchedEl) {
      unmatchedEl.innerHTML = miss.length
        ? '<b>未匹配（请核对形近字，如 子/孑、炽焰/纯烬）：</b><br>' + miss.map(esc).join('、')
        : '';
    }
  };
  const matchBtn = $('box-match');
  if (matchBtn) matchBtn.addEventListener('click', doMatch);

  /* —— 全选 / 全不选 —— */
  const allBtn = $('box-all'), noneBtn = $('box-none');
  if (allBtn) allBtn.addEventListener('click', (e) => { e.preventDefault(); applyBox(ALL_NAMES()); renderGrid(); say('已全选'); });
  if (noneBtn) noneBtn.addEventListener('click', (e) => { e.preventDefault(); applyBox([]); renderGrid(); say('已清空'); });

  /* —— 导出 JSON —— */
  const expBtn = $('box-export');
  if (expBtn) expBtn.addEventListener('click', (e) => {
    e.preventDefault();
    const body = JSON.stringify({ v: 1, exportedAt: new Date().toISOString(), names: [...BOX] }, null, 1);
    try {
      const blob = new Blob([body], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'box.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 3000);
      say('已导出 ' + BOX.size + ' 名');
    } catch (err) { say('导出失败：' + err.message); }
  });

  /* —— 导入 JSON —— */
  function importJson(text) {
    let j;
    try { j = JSON.parse(text); } catch (e) { say('JSON 解析失败：' + e.message); return; }
    let names = null;
    if (Array.isArray(j)) names = j;
    else if (j && Array.isArray(j.names)) names = j.names;
    else if (j && Array.isArray(j.box)) names = j.box;
    if (!names) { say('JSON 里找不到名字数组（支持 [] 或 {"names":[]}）'); return; }
    names = names.filter(x => typeof x === 'string');
    const valid = new Set(ALL_NAMES());
    const miss = names.filter(n => !valid.has(n));
    applyBox(names);
    if (gridReady) renderGrid();
    say('导入 ' + (names.length - miss.length) + ' 个' + (miss.length ? '，未匹配 ' + miss.length + ' 个' : ''));
    if (unmatchedEl) {
      unmatchedEl.innerHTML = miss.length
        ? '<b>未匹配（请核对形近字，如 子/孑、炽焰/纯烬）：</b><br>' + miss.map(esc).join('、')
        : '';
    }
  }
  if (fileInput) {
    fileInput.addEventListener('change', () => {
      const f = fileInput.files && fileInput.files[0];
      if (!f) return;
      const rd = new FileReader();
      rd.onload = () => importJson(String(rd.result || ''));
      rd.readAsText(f);
    });
  }
  const pickBtn = $('box-pick');
  if (pickBtn) pickBtn.addEventListener('click', (e) => { e.preventDefault(); fileInput && fileInput.click(); });
  if (drop) {
    ['dragover', 'dragenter'].forEach(t => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', (e) => {
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (!f) return;
      const rd = new FileReader();
      rd.onload = () => importJson(String(rd.result || ''));
      rd.readAsText(f);
    });
  }

  /* 惰性渲染：443 个 checkbox 的 DOM 构建推迟到面板第一次展开。
     2026-12-12 实测：页面一加载就建 443 个勾选框，是首屏白屏的主要开销（手机上更明显）。
     BOX / POOL 的计算仍在此刻立即完成——抽签逻辑不依赖网格 DOM。 */
  panel.addEventListener('toggle', () => {
    if (panel.open && !gridReady) { gridReady = true; renderGrid(); }
  });
  say('已载入 ' + BOX.size + ' 名');
})();

/* PWA：任何一次渲染后，新出现的 img[data-remote] 自动按可见性水合。
   用 MutationObserver 而不是改渲染函数，保证本地版路径零影响。 */
(function watchRemoteImgs() {
  if (!REMOTE || typeof MutationObserver === 'undefined') return;
  try {
    const mo = new MutationObserver((muts) => {
      for (const m of muts) {
        for (const n of m.addedNodes) {
          if (n.nodeType !== 1) continue;
          if (n.getAttribute && n.getAttribute('data-remote')) hydrateWithin(n.parentNode || n);
          else hydrateWithin(n);
        }
      }
    });
    ['stage-result', 'eligible', 'cards'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) mo.observe(el, { childList: true, subtree: true });
    });
  } catch (e) {}
})();
