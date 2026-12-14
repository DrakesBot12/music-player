// Service worker: приложение открывается без интернета.
// Статика Next (/_next/static) — из кэша; страницы — сначала сеть, при её отсутствии — кэш.
// Музыка в кэш не попадает: она и так лежит у пользователя.
const VERSION = "lira-v32";
const FONTS = "lira-fonts";
const SHELL = ["/", "/library/", "/liked/", "/playlists/", "/playlist/", "/history/", "/year/", "/settings/", "/search/", "/receive/", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(VERSION)
      .then((c) => c.addAll(SHELL).catch(() => {}))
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
  if (req.method !== "GET") return;
  const url = new URL(req.url);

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

  if (req.mode === "navigate" || req.headers.get("accept")?.includes("text/html")) {
    // Страница одна и та же при любом ?id=… — храним по адресу без параметров, иначе кэш растёт
    // с каждым альбомом и плейлистом. Ответы с ошибкой не храним.
    const page = url.pathname.endsWith("/") ? url.pathname : url.pathname + "/";
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && !res.redirected) {
            const copy = res.clone();
            e.waitUntil(caches.open(VERSION).then((c) => c.put(page, copy)));
          }
          return res;
        })
        .catch(async () => {
          const c = await caches.open(VERSION);
          return (await c.match(page)) || (await c.match("/")) || (await caches.match(page)) || Response.error();
        }),
    );
  }
});
