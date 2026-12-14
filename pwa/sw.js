/*
 * 明日方舟 · 自限抽签器 —— Service Worker
 *
 * 职责边界很小，只做一件事：**让「应用外壳」离线可用**。
 *   · 外壳 = index.html / manifest / 图标
 *   · 图片（干员头像、敌人图标、地图预览）**不由这里接管** ——
 *     它们由页面自己用 Cache API 按需缓存（桶名 `ak-img-v1`），
 *     页面对每张图的降级策略（三级回退 → 色块占位）也由页面自己决定。
 *
 * 这样做的好处：外壳更新时不用清图片缓存，图片缓存也不会拖慢外壳更新。
 */

const VERSION = 'ak-draw-shell-v2';

/** 需要离线可用的外壳资源（相对 sw.js 所在目录） */
const SHELL = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];

/** 哪些同源请求走「缓存优先」 */
const SHELL_MATCHERS = [/\/$/, /\/index\.html$/, /\/manifest\.webmanifest$/, /\/icons\//];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
      .catch((err) => {
        // 外壳缓存失败不该阻止 SW 安装（否则永远装不上）
        console.warn('[sw] 外壳预缓存失败：', err);
      })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            // 清掉旧版本外壳；图片桶 `ak-img-v1` 是页面管理的，保留
            .filter((k) => k !== VERSION && k !== 'ak-img-v1')
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // 跨域（GitHub raw 的图）一律不接管：让页面自己 fetch + 缓存 + 降级
  if (url.origin !== self.location.origin) return;

  const isShell = SHELL_MATCHERS.some((re) => re.test(url.pathname));
  if (!isShell) return;

  event.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match('./index.html'));
    })
  );
});
