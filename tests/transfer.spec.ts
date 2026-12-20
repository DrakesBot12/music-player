import type { BrowserContext, Page, WebSocketRoute } from "@playwright/test";
import { expect, test, tone, TRACKS } from "./lira";

// Компьютер и телефон — два разных браузера. Supabase подменяем: он только разносит короткие сообщения.
function relay() {
  const all = new Map<WebSocketRoute, Set<string>>();
  return (ctx: BrowserContext) =>
    ctx.routeWebSocket(/realtime/, (ws) => {
      all.set(ws, new Set());
      ws.onClose(() => void all.delete(ws));
      ws.onMessage((raw) => {
        if (typeof raw !== "string") {
          // рассылка: 7 байт длин, номера, комната, событие, данные — другим уходит без номеров
          const [, joinLen, refLen, topicLen, eventLen, metaLen, json] = raw;
          const body = raw.subarray(7 + joinLen + refLen);
          const topic = body.subarray(0, topicLen).toString();
          const out = Buffer.concat([Buffer.from([4, topicLen, eventLen, metaLen, json]), body]);
          for (const [w, topics] of all) if (w !== ws && topics.has(topic)) w.send(out);
          return;
        }
        const [joinRef, ref, topic, event] = JSON.parse(raw);
        if (event === "phx_join") all.get(ws)!.add(topic);
        ws.send(JSON.stringify([joinRef, ref, topic, "phx_reply", { status: "ok", response: { postgres_changes: [] } }]));
      });
    });
}

/** Облачные коробки синхронизации: у каждой номер версии и зашифрованный текст */
function box() {
  const all = new Map<string, { rev: number; data: string }>();
  const seen: string[] = [];
  return {
    seen,
    all,
    on: (p: Page) =>
      p.route(/rpc\/sync_(get|put|drop)/, (r) => {
        const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
        if (r.request().method() === "OPTIONS") return r.fulfill({ headers });
        const q = r.request().postDataJSON();
        const b = all.get(q.box);
        const url = r.request().url();
        if (url.includes("sync_drop")) {
          all.delete(q.box);
          return r.fulfill({ headers, status: 204 });
        }
        if (url.includes("sync_get")) return r.fulfill({ headers, json: b ? { rev: b.rev, data: q.known === b.rev ? null : b.data } : null });
        if (q.expect !== (b?.rev ?? 0)) return r.fulfill({ headers, json: null });
        seen.push(q.body);
        all.set(q.box, { rev: (b?.rev ?? 0) + 1, data: q.body });
        return r.fulfill({ headers, json: (b?.rev ?? 0) + 1 });
      }),
  };
}

const json = (page: Page, path: string) =>
  page.evaluate(async (path) => {
    let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle("library");
    const parts = path.split("/");
    for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p);
    return JSON.parse(await (await (await dir.getFileHandle(parts.at(-1)!)).getFile()).text());
  }, path);

/** Пункт меню песни в «Треках» */
async function menu(page: Page, title: string, item: string) {
  await page.goto("/library/");
  await page.locator("#main-scroll").getByText(title, { exact: true }).first().click({ button: "right", timeout: 20_000 });
  await page.getByRole("menuitem", { name: item }).click();
}
async function retitle(page: Page, title: string, field: string, value: string) {
  await menu(page, title, "О треке и редактирование");
  await page.locator(`span.label:text-is("${field}") + input`).fill(value);
  await page.getByRole("button", { name: "Сохранить" }).click();
  await page.waitForTimeout(800);
}

const files = (page: Page) =>
  page.evaluate(async () => {
    const lib = await (await navigator.storage.getDirectory()).getDirectoryHandle("library");
    const out: Record<string, number> = {};
    for await (const d of lib.values()) {
      if (d.kind === "file") out[d.name] = (await (d as FileSystemFileHandle).getFile()).size;
      else for await (const f of (d as FileSystemDirectoryHandle).values()) out[`${d.name}/${f.name}`] = (await (f as FileSystemFileHandle).getFile()).size;
    }
    return out;
  });

/** «Добавить устройство» на одном, ссылка из QR — на другом. inside — ещё выбрать, где хранить музыку; merge — у другого свои лайки */
async function pair(page: Page, other: Page, inside: boolean, merge = false) {
  await page.goto("/settings/");
  await page.getByRole("button", { name: "Добавить устройство" }).click();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Скопировать ссылку" }).click();
  await other.goto(await page.evaluate(() => navigator.clipboard.readText()));
  if (inside) await other.getByRole("button", { name: "Внутри Лиры", exact: true }).click({ timeout: 30_000 });
  if (merge) {
    // своё у второго есть: сначала спрашивает, а компьютер ждёт
    await expect(other.getByRole("dialog", { name: "Сложить лайки вместе?" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("прочитал код. Закончите подключение на нём.")).toBeVisible();
    await other.getByRole("button", { name: "Сложить вместе" }).click();
  }
  await expect(other.getByRole("dialog", { name: "Подключено" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("dialog", { name: "Подключено" })).toBeVisible({ timeout: 30_000 });
}
const audio = async (p: Page) => Object.keys(await files(p)).filter((k) => /audio\./.test(k));

test("мои устройства: подключить, перенести музыку, новое, обрыв и остановка", async ({ lira, page, browser, baseURL }) => {
  test.skip(lira.phone, "оба устройства открываем сами");
  test.setTimeout(240_000);
  const wire = relay();
  const cloud = box();
  await wire(page.context());
  await cloud.on(page);
  page.on("dialog", (d) => d.accept());
  await lira.start();
  await (await lira.add(TRACKS.slice(0, 3))).waitFor();

  const ctx = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: "block" });
  await wire(ctx);
  const phone = await ctx.newPage();
  await cloud.on(phone);
  const errors: string[] = [];
  phone.on("pageerror", (e) => errors.push(e.message));
  phone.on("dialog", (d) => d.accept());
  await ctx.addInitScript(() => {
    localStorage.setItem("lira:prefs", JSON.stringify({ introSeen: "2" }));
    Object.assign(window, { showDirectoryPicker: undefined });
  });

  // сверяем по байтам, поэтому без сжатия
  await ctx.addInitScript(() => localStorage.getItem("lira:move") ?? localStorage.setItem("lira:move", JSON.stringify({ quality: "original" })));

  // первый запуск на телефоне: подключились — и сразу забираем
  await pair(page, phone, true);
  await phone.getByRole("button", { name: "Перенести музыку" }).click({ timeout: 20_000 });
  await expect(phone.getByText("Дошло: 2 трека")).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText("Дошло: 2 трека")).toBeVisible();
  const first = await files(phone);
  const there = await files(page);
  for (const [k, size] of Object.entries(there)) if (k.includes("/") && !k.includes("lira-stats")) expect(first[k], k).toBe(size);
  await phone.getByRole("button", { name: "Хорошо" }).click();
  await page.getByRole("button", { name: "Хорошо" }).click();
  await phone.goto("/library/");
  await expect(phone.locator("#main-scroll").getByText("Сияние", { exact: true }).first()).toBeVisible();

  // на компьютере появилась песня — телефон предлагает сам, едет одна она
  await (await lira.add([{ name: "Мята - Снег.wav", mimeType: "audio/wav", buffer: tone(440, 12, 44100) }])).waitFor();
  await expect(phone.getByText(/есть новые песни: 1/)).toBeVisible({ timeout: 20_000 });
  await phone.getByRole("button", { name: "Забрать", exact: true }).click();
  await expect(phone.getByText("Дошло: 1 трек")).toBeVisible({ timeout: 40_000 });
  expect(await audio(phone)).toHaveLength(3);
  await phone.getByRole("button", { name: "Хорошо" }).click();

  // песню на компьютере убрали — телефон спрашивает, но сам ничего не стирает
  await page.evaluate(async () => (await (await navigator.storage.getDirectory()).getDirectoryHandle("library")).removeEntry("Вечер", { recursive: true }));
  await page.reload();

  // другое качество: сжимается только большой файл, прежний не остаётся
  await phone.goto("/settings/");
  const row = phone.getByRole("group", { name: "Компьютер" });
  await row.getByRole("button", { name: "Изменить" }).click({ timeout: 20_000 });
  await phone.getByRole("button", { name: "Экономное", exact: true }).click();
  await phone.getByRole("button", { name: "Проверить обновления" }).click();
  await expect(phone.getByText(/Дошло: /)).toBeVisible({ timeout: 60_000 });
  await expect(phone.getByText(/там их больше нет: Вечер/)).toBeVisible();
  const small = await files(phone);
  expect(small["Вечер/track.json"]).toBeGreaterThan(0);
  expect(Object.keys(small).filter((k) => /audio\.m4a/.test(k))).toEqual(["Снег/audio.m4a"]);
  expect(small["Снег/audio.wav"]).toBeUndefined();
  await phone.getByRole("button", { name: "Хорошо" }).click();

  // название поправили на телефоне, альбом — на компьютере: после переноса целы оба
  await retitle(phone, "Снег", "Название", "Снег (мой)");
  await retitle(page, "Снег", "Альбом", "Зима");
  // на компьютере под именем «Вечер» теперь другая песня: здешняя не пропадает и не получает чужого
  await (await lira.add([{ name: "Другие - Вечер.wav", mimeType: "audio/wav", buffer: tone(550, 15) }])).waitFor();
  await phone.goto("/settings/");
  await row.getByRole("button", { name: "Изменить" }).click({ timeout: 20_000 });
  await expect(phone.getByRole("button", { name: /Забрать · 1 трек/ })).toBeVisible({ timeout: 20_000 });
  await phone.getByRole("button", { name: /Забрать · 1 трек/ }).click();
  await expect(phone.getByText(/Дошло: /)).toBeVisible({ timeout: 60_000 });
  const snow = await json(phone, "Снег/track.json");
  expect([snow.title, snow.album]).toEqual(["Снег (мой)", "Зима"]);
  const both = await files(phone);
  expect(both["Вечер (2)/audio.wav"]).toBe(small["Вечер/audio.wav"]);
  expect(Object.keys(both).filter((k) => /^Вечер\/audio\./.test(k))).toHaveLength(1);
  expect((await json(phone, "Вечер/track.json")).artist).toBe("Другие");
  expect((await json(phone, "Вечер (2)/track.json")).artist).toBe("Город");
  await phone.getByRole("button", { name: "Хорошо" }).click();

  // начали с компьютера, остановили на телефоне, продолжили с компьютера
  const big = [1, 2, 3, 4].map((n) => ({ name: `Гудок - Длинный ${n}.wav`, mimeType: "audio/wav", buffer: tone(200 + n, 110, 44100) }));
  await (await lira.add(big)).waitFor();
  await page.goto("/settings/");
  const there2 = page.getByRole("group", { name: "Телефон" });
  await there2.getByRole("button", { name: "Изменить" }).click({ timeout: 20_000 });
  await page.getByRole("button", { name: "Оригинал", exact: true }).click();
  await page.getByRole("button", { name: "Перенести", exact: true }).click();
  await expect(phone.getByText(/Гудок — Длинный/)).toBeVisible({ timeout: 30_000 });
  await phone.getByRole("button", { name: "Остановить" }).click();
  await expect(phone.getByText(/Остановлено: дошло/)).toBeVisible();
  await page.getByRole("button", { name: "Продолжить" }).click();
  await expect(phone.getByText(/Дошло: /)).toBeVisible({ timeout: 90_000 });
  expect((await audio(phone)).filter((k) => /^Длинный/.test(k))).toHaveLength(4);
  expect(errors).toEqual([]);
  await ctx.close();
});

test("лайки сверяются между устройствами, в том числе поставленные без сети", async ({ lira, page, browser, baseURL }) => {
  test.skip(lira.phone, "оба устройства открываем сами");
  test.setTimeout(240_000);
  const wire = relay();
  const cloud = box();
  await wire(page.context());
  await cloud.on(page);
  await lira.start();
  await (await lira.add()).waitFor();
  const like = (on: Page) => on.keyboard.press("KeyL");
  const liked = async (on: Page, name: string, n: number) => {
    await on.goto("/liked/");
    await expect(on.locator("#main-scroll").getByText(name, { exact: true })).toHaveCount(n, { timeout: 20_000 });
  };
  await lira.play("Сияние");
  await like(page);
  await page.waitForTimeout(700);

  const ctx = await browser.newContext({ baseURL, viewport: { width: 1200, height: 800 }, serviceWorkers: "block" });
  await wire(ctx);
  const other = await ctx.newPage();
  await cloud.on(other);
  other.on("dialog", (d) => d.accept());
  await ctx.addInitScript(() => localStorage.setItem("lira:prefs", JSON.stringify({ introSeen: "2" })));

  // на втором уже своя библиотека со своим лайком — после знакомства складывается, ничего не пропадает
  await other.goto("/");
  await other.getByRole("button", { name: /Хранить внутри браузера/ }).click();
  await other.goto("/library/");
  await other.locator("input[type=file][multiple]:not([webkitdirectory])").first().setInputFiles(TRACKS);
  await other.getByText(/Добавлено треков: \d+/).first().waitFor();
  await other.goto("/library/");
  await other.locator("#main-scroll").getByText("Снег", { exact: true }).first().dblclick();
  await other.waitForTimeout(600);
  await like(other);
  await other.waitForTimeout(900);
  await pair(page, other, false, true);
  await other.getByRole("button", { name: /Готово|Потом/ }).click();
  await liked(other, "Сияние", 1);
  await liked(other, "Снег", 1);

  // второе устройство без сети ставит лайк, первое тем временем убирает свой
  const second = other.locator("#main-scroll");
  await other.goto("/library/");
  await ctx.setOffline(true);
  await second.getByText("Вечер", { exact: true }).first().dblclick();
  await other.waitForTimeout(600);
  await like(other);
  await other.waitForTimeout(700);
  await lira.play("Сияние");
  await like(page);
  await page.waitForTimeout(5000);
  await ctx.setOffline(false);
  await other.waitForTimeout(3000);
  await liked(other, "Вечер", 1);
  await liked(other, "Сияние", 0);
  await page.reload();
  await liked(page, "Вечер", 1);
  await liked(page, "Сияние", 0);
  expect(cloud.seen.length).toBeGreaterThan(1);
  expect(cloud.seen.join("")).not.toContain("Сияние");

  // удалили только здесь: лайк общий и остаётся у второго
  await menu(page, "Вечер", "Удалить с этого устройства");
  await page.waitForTimeout(4000);
  await liked(other, "Вечер", 1);

  // удалили везде: второй сначала спрашивает
  await menu(page, "Снег", "Удалить везде");
  const ask = other.getByRole("dialog", { name: "Удалить песню и отсюда?" });
  await other.reload();
  await expect(ask).toBeVisible({ timeout: 20_000 });
  await expect(ask.getByText("Мята — Снег")).toBeVisible();
  await ask.getByRole("button", { name: "Удалить", exact: true }).click();
  await other.goto("/library/");
  await expect(second.getByText("Снег", { exact: true })).toHaveCount(0, { timeout: 10_000 });
  await liked(other, "Снег", 0);

  // library.json пропал, а лайк поставили раньше, чем сверились: остальные лайки не стираются
  await page.evaluate(async () => (await (await navigator.storage.getDirectory()).getDirectoryHandle("library")).removeEntry("library.json"));
  await lira.play("Сияние");
  await like(page);
  await page.waitForTimeout(5000);
  await liked(other, "Вечер", 1);
  await liked(other, "Сияние", 1);

  // вернуть как было до подключения: второе устройство отключается, хоть его и нет рядом
  await ctx.setOffline(true);
  await page.goto("/settings/");
  await page.getByRole("button", { name: "Вернуть как было до подключения" }).click();
  await expect(page.getByText("Лайки и плейлисты как до подключения")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("group", { name: "Компьютер" })).toHaveCount(0);
  await liked(page, "Сияние", 1);
  await liked(page, "Вечер", 0);
  // у отключённого старого ключа больше ничего не открывает
  await ctx.setOffline(false);
  await other.goto("/settings/");
  await expect(other.getByText(/Это устройство отключили/)).toBeVisible({ timeout: 20_000 });
  await expect(other.getByRole("button", { name: "Отключить это устройство" })).toHaveCount(0);
  expect(cloud.all.size).toBe(2);
  await ctx.close();
});
