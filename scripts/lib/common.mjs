/**
 * 抓取脚本共用工具（零依赖，仅 node 内置）
 *
 * 设计要点：
 *  - fetchJson/fetchBuf 统一 3 次退避重试；404 立即抛出（不重试），由调用方决定降级
 *  - pool() 并发池，默认 6
 *  - 所有脚本共用同一套 --dry-run / --force / --limit 参数语义
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const P = (...p) => path.join(ROOT, ...p);

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const fmtBytes = (n) =>
  n >= 1073741824 ? (n / 1073741824).toFixed(2) + ' GB'
  : n >= 1048576 ? (n / 1048576).toFixed(2) + ' MB'
  : n >= 1024 ? (n / 1024).toFixed(1) + ' KB'
  : n + ' B';

export const UA = 'arknights-draw/1.0 (+https://github.com/)';

/* ── 参数 ────────────────────────────────────────────────── */

export function parseArgs(argv = process.argv.slice(2)) {
  const a = { dryRun: false, force: false, strict: false, limit: Infinity };
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t === '--dry-run') a.dryRun = true;
    else if (t === '--force') a.force = true;
    else if (t === '--strict') a.strict = true;
    else if (t === '--limit') a.limit = Number(argv[++i]) || Infinity;
    else if (t.startsWith('--limit=')) a.limit = Number(t.slice(8)) || Infinity;
  }
  return a;
}

export const ensureDir = (d) => mkdirSync(d, { recursive: true });

/* ── 带重试的请求 ────────────────────────────────────────── */

export class HttpError extends Error {
  constructor(status, url) {
    super(`HTTP ${status}`);
    this.status = status;
    this.url = url;
  }
}

/**
 * @param {string} url
 * @param {object} opts { headers, retries=3, timeout=60000, method }
 * @returns {Promise<Response>} 已校验 ok
 */
export async function request(url, opts = {}) {
  const { headers = {}, retries = 3, timeout = 60000 } = opts;
  let lastErr;
  for (let i = 0; i < retries; i++) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeout);
    try {
      const r = await fetch(url, {
        headers: { 'User-Agent': UA, ...headers },
        signal: ac.signal,
      });
      clearTimeout(timer);
      if (r.ok) return r;
      // 404/403 这类确定性失败不重试，交给调用方降级
      if (r.status === 404 || r.status === 403 || r.status === 401) {
        // GitHub 把「配额耗尽」也报成 403，这里给出可操作提示
        if (r.status === 403 && r.headers.get('x-ratelimit-remaining') === '0') {
          const reset = Number(r.headers.get('x-ratelimit-reset')) * 1000;
          const mins = reset ? Math.max(1, Math.round((reset - Date.now()) / 60000)) : null;
          const err = new HttpError(403, url);
          err.rateLimited = true;
          err.hint = `GitHub API 配额已用尽（未认证 60 次/小时）` +
            (mins ? `，约 ${mins} 分钟后重置` : '') +
            `。设置环境变量 GITHUB_TOKEN 可提到 5000 次/小时。`;
          throw err;
        }
        throw new HttpError(r.status, url);
      }
      // 429 限流：尊重 Retry-After
      if (r.status === 429) {
        const ra = Number(r.headers.get('retry-after')) || 0;
        lastErr = new HttpError(429, url);
        await sleep(Math.max(ra * 1000, 2000 * (i + 1)));
        continue;
      }
      lastErr = new HttpError(r.status, url);
      await sleep(500 * 2 ** i); // 500ms / 1s / 2s
    } catch (e) {
      clearTimeout(timer);
      if (e instanceof HttpError && (e.status === 404 || e.status === 403 || e.status === 401)) throw e;
      lastErr = e;
      await sleep(500 * 2 ** i);
    }
  }
  throw lastErr;
}

export async function fetchJson(url, opts) {
  const r = await request(url, opts);
  return r.json();
}

export async function fetchBuf(url, opts) {
  const r = await request(url, opts);
  return Buffer.from(await r.arrayBuffer());
}

/* ── 并发池 ──────────────────────────────────────────────── */

/**
 * @param {Array} items
 * @param {number} n 并发度
 * @param {(item, idx) => Promise<any>} fn
 */
export async function pool(items, n, fn) {
  const out = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(n, items.length) || 1 }, async () => {
    while (cursor < items.length) {
      const i = cursor++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

/* ── 进度 ────────────────────────────────────────────────── */

export function makeProgress(total, step = 50) {
  let done = 0;
  const t0 = Date.now();
  return {
    tick(n = 1) {
      done += n;
      if (done % step === 0 || done === total) {
        const pct = total ? ((done / total) * 100).toFixed(1) : '0.0';
        const sec = ((Date.now() - t0) / 1000).toFixed(0);
        console.log(`  已拉 ${done}/${total}（${pct}%）  ${sec}s`);
      }
    },
    get done() { return done; },
  };
}

/* ── 干员表缓存（ETag 条件请求） ─────────────────────────── */

export const CT_JSON = 'cache/character_table.json';
export const CT_ETAG = 'cache/character_table.etag';
export const CT_URL =
  'https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData/master/zh_CN/gamedata/excel/character_table.json';

/**
 * 拉 character_table，命中 304 则复用缓存。
 * @returns {Promise<{table: object, fromCache: boolean, bytes: number}>}
 */
export async function loadCharacterTable(fs) {
  ensureDir(P('cache'));
  const jsonPath = P(CT_JSON);
  const etagPath = P(CT_ETAG);

  const cached = fs.existsSync(jsonPath) ? fs.readFileSync(jsonPath, 'utf8') : null;
  const etag = fs.existsSync(etagPath) ? fs.readFileSync(etagPath, 'utf8').trim() : null;

  const headers = {};
  if (cached && etag) headers['If-None-Match'] = etag;

  let r;
  try {
    r = await request(CT_URL, { headers });
  } catch (e) {
    if (cached) {
      console.log(`  ⚠ character_table 请求失败（${e.message}），改用本地缓存`);
      return { table: JSON.parse(cached), fromCache: true, bytes: Buffer.byteLength(cached) };
    }
    throw e;
  }

  if (r.status === 304 && cached) {
    console.log('  character_table 未变化（304），复用缓存');
    return { table: JSON.parse(cached), fromCache: true, bytes: Buffer.byteLength(cached) };
  }

  const txt = await r.text();
  fs.writeFileSync(jsonPath, txt, 'utf8');
  const newEtag = r.headers.get('etag');
  if (newEtag) fs.writeFileSync(etagPath, newEtag, 'utf8');
  return { table: JSON.parse(txt), fromCache: false, bytes: Buffer.byteLength(txt) };
}
