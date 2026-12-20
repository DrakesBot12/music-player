// Service worker: приложение открывается без интернета.
// Статика Next (/_next/static) — из кэша; страницы — сначала сеть, при её отсутствии — кэш.
// Музыка в кэш не попадает: она и так лежит у пользователя.
const VERSION = "lira-v41";
// Номер версии Лиры: по нему открытая вкладка узнаёт, что вышла новая (store/update.ts). Вписывает scripts/postexport.mjs.
const APP = "";
const FONTS = "lira-fonts";
const SHELL = ["/", "/library/", "/liked/", "/playlists/", "/playlist/", "/album/", "/artist/", "/history/", "/year/", "/settings/", "/search/", "/receive/", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png"];

// Данные страниц для переходов без перезагрузки; список вписывает scripts/postexport.mjs.
const PAYLOAD = [];

// Сеть бывает не выключена, а «молчит»: соединение висит минутами (провайдер не пускает к сайту).
// Ждём недолго, дальше отвечаем сохранённым, а ближайшую минуту сеть уже не ждём вовсе.
const PATIENCE = 2500;
let quietUntil = 0;
async function netOrSaved(e, key) {
  const head = e.request.method === "HEAD";
  const c = await caches.open(VERSION);
  const net = fetch(e.request).then((res) => {
    quietUntil = 0;
    if (res.ok && !res.redirected && !head) {
      const copy = res.clone();
      e.waitUntil(c.put(key, copy));
    }
    return res;
  });
  const hit = (await c.match(key)) || (await caches.match(key));
  if (!hit) return net;
  const saved = () => (head ? new Response(null, { headers: hit.headers }) : hit);
  const late = net.catch(saved);
  e.waitUntil(late);
  if (Date.now() < quietUntil) return saved();
  return Promise.race([
    late,
    new Promise((res) =>
      setTimeout(() => {
        quietUntil = Date.now() + 60_000;
        res(saved());
      }, PATIENCE),
    ),
  ]);
}

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(VERSION)
      .then((c) => Promise.all([c.addAll(SHELL).catch(() => {}), c.addAll(PAYLOAD).catch(() => {})]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => {
        // Прошлую версию держим: давно открытая вкладка после обновления ещё просит её файлы.
        const num = (k) => Number(/^lira-v(\d+)$/.exec(k)?.[1] ?? -1);
        const prev = keys.filter((k) => k !== VERSION && num(k) >= 0).sort((a, b) => num(b) - num(a))[0];
        return Promise.all(keys.filter((k) => k !== VERSION && k !== FONTS && k !== prev).map((k) => caches.delete(k)));
      })
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  const page = url.pathname.endsWith("/") ? url.pathname : url.pathname + "/";
  // перед переходом Next спрашивает, на месте ли страница
  if (req.method === "HEAD" && url.origin === location.origin) return e.respondWith(netOrSaved(e, page));
  if (req.method !== "GET") return;

  // Шрифты Google — кэшируем, чтобы выбранные шрифты работали офлайн.
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    e.respondWith(
      caches.open(FONTS).then(async (c) => {
        const hit = await c.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) c.put(req, res.clone());
        return res;
      }),
    );
    return;
  }

  if (url.origin !== location.origin) return;

  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    e.respondWith(
      caches.open(VERSION).then(async (c) => {
        const hit = (await c.match(req)) || (await caches.match(req));
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) c.put(req, res.clone());
        return res;
      }),
    );
    return;
  }

  if (url.pathname.endsWith(".txt")) return e.respondWith(netOrSaved(e, url.pathname));

  if (req.mode === "navigate" || req.headers.get("accept")?.includes("text/html")) {
    // Страница одна и та же при любом ?id=… — храним по адресу без параметров, иначе кэш растёт
    // с каждым альбомом и плейлистом. Ответы с ошибкой не храним.
    e.respondWith(
      netOrSaved(e, page).catch(async () => (await caches.match("/")) || Response.error()),
    );
  }
});
