// Service Worker: アプリ本体と日本語訳 (rfcs/ja/・pdfs/ja/・texts/ja/、書き直すことがある) はネットワーク優先 + キャッシュフォールバック、
// RFC 本文 (不変) はキャッシュ優先で保存し、オフラインでも再読できるようにする。
const VERSION = 'v14';
const SHELL_CACHE = `rfcreader-shell-${VERSION}`;
const TEXT_CACHE = 'rfcreader-texts';
// pdf.js (vendor/) は PDF を初めて開いたときに取得し、下のネットワーク優先の処理でキャッシュする
const SHELL = [
  './', './index.html', './styles.css', './manifest.webmanifest', './icons/icon.svg',
  './src/app.js', './src/rfc-parser.js', './src/render.js', './src/source-location.js', './src/translation.js',
  './src/pdf-reader.js', './src/pdf-extract.js', './src/pdf-graphics.js', './src/pdf-layout.js',
  './src/imported-document.js', './src/text-storage.js', './vendor/marked/marked.esm.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((c) => c.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('rfcreader-shell-') && k !== SHELL_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const isRfcText = (url) => /\/rfc\d{1,5}\.txt$/.test(url.pathname);
const canCache = (response) => response.ok && !/\b(?:no-store|private)\b/i.test(response.headers.get('Cache-Control') || '');

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // 生成状況、正解、個人の回答をオフラインキャッシュに残さない。
  if (/\/api\//.test(url.pathname)) return;
  // Hono が描画する問題画面には利用者ごとの回答が含まれる。
  if (/\/quiz(?:\/|(?:\.html)?$)/.test(url.pathname)) return;

  if (isRfcText(url)) {
    event.respondWith(
      caches.open(TEXT_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (canCache(res)) cache.put(req, res.clone());
        return res;
      }),
    );
    return;
  }

  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (canCache(res)) {
            const copy = res.clone();
            caches.open(SHELL_CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(async () => {
          const hit = await caches.match(req);
          if (hit) return hit;
          if (req.mode === 'navigate') return caches.match('./index.html');
          throw new Error('offline');
        }),
    );
  }
});
