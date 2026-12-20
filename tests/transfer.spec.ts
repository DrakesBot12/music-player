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

/** Облачная коробка синхронизации: номер версии и зашифрованный текст */
function box() {
  let rev = 0;
  let data = "";
  const seen: string[] = [];
  return {
    seen,
    on: (p: Page) =>
      p.route(/rpc\/sync_(get|put)/, (r) => {
        const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
        if (r.request().method() === "OPTIONS") return r.fulfill({ headers });
        const q = r.request().postDataJSON();
        if (r.request().url().includes("sync_get")) return r.fulfill({ headers, json: rev ? { rev, data: q.known === rev ? null : data } : null });
        if (q.expect !== rev) return r.fulfill({ headers, json: null });
        seen.push((data = q.body));
        return r.fulfill({ headers, json: ++rev });
      }),
  };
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

test("передача на телефон: первый раз, повтор без лишнего, обрыв", async ({ lira, page, browser, baseURL }) => {
  test.skip(lira.phone, "оба устройства открываем сами");
  test.setTimeout(240_000);
  const wire = relay();
  await wire(page.context());
  await lira.start();
  await (await lira.add(TRACKS.slice(0, 3))).waitFor();
  await lira.play("Сияние");
  await page.keyboard.press("KeyL");
  await page.keyboard.press("Space");
  await page.waitForTimeout(700);

  const ctx = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: "block" });
  await wire(ctx);
  const phone = await ctx.newPage();
  const errors: string[] = [];
  phone.on("pageerror", (e) => errors.push(e.message));
  phone.on("dialog", (d) => d.accept());
  await ctx.addInitScript(() => {
    if (location.protocol === "about:") return;
    localStorage.setItem("lira:prefs", JSON.stringify({ introSeen: "2" }));
    Object.assign(window, { showDirectoryPicker: undefined });
  });

  const offer = async (quality: string) => {
    await lira.open("/settings/");
    await page.getByRole("button", { name: "Передать на телефон" }).click();
    await page.getByRole("button", { name: quality, exact: true }).click();
    await page.getByRole("button", { name: /Показать QR-код/ }).click();
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.getByRole("button", { name: "Скопировать ссылку" }).click();
    await phone.goto("about:blank");
    await phone.goto(await page.evaluate(() => navigator.clipboard.readText()));
  };

  await offer("Оригинал");
  await phone.getByRole("button", { name: "Внутри Лиры" }).click({ timeout: 30_000 });
  await expect(phone.getByText("Музыка на месте")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Готово, музыка на телефоне/)).toBeVisible();
  const first = await files(phone);
  expect(Object.keys(first).filter((k) => /audio\./.test(k))).toHaveLength(2);
  const there = await files(page);
  for (const [k, size] of Object.entries(there)) if (k.includes("/") && !k.includes("lira-stats")) expect(first[k], k).toBe(size);

  await phone.getByRole("button", { name: "Слушать" }).click();
  await expect(phone.locator("#main-scroll")).toBeVisible();
  await phone.goto("/liked/");
  await expect(phone.locator("#main-scroll").getByText("Сияние", { exact: true }).first()).toBeVisible();

  // новый трек — едет один он
  await (await lira.add([{ name: "Мята - Снег.wav", mimeType: "audio/wav", buffer: tone(440, 12, 44100) }])).waitFor();
  await offer("Оригинал");
  await phone.getByRole("button", { name: /как в прошлый раз/ }).click({ timeout: 30_000 });
  await expect(phone.getByText("Музыка на месте")).toBeVisible({ timeout: 30_000 });
  expect(Object.keys(await files(phone)).filter((k) => /audio\./.test(k))).toHaveLength(3);

  // другое качество (короткие тихие гудки и так меньше — сжимается только большой файл), телефон перезагрузили посередине — доезжает
  await offer("Экономное");
  await phone.reload();
  await phone.getByRole("button", { name: /как в прошлый раз/ }).click({ timeout: 40_000 });
  await expect(phone.getByText("Музыка на месте")).toBeVisible({ timeout: 60_000 });
  const small = await files(phone);
  expect(Object.keys(small).filter((k) => /audio\.m4a/.test(k))).toEqual(["Снег/audio.m4a"]);
  expect(small["Снег/audio.wav"]).toBeUndefined();

  // остановили на телефоне, продолжили с компьютера
  const big = [1, 2, 3, 4].map((n) => ({ name: `Гудок - Длинный ${n}.wav`, mimeType: "audio/wav", buffer: tone(200 + n, 110, 44100) }));
  await (await lira.add(big)).waitFor();
  await offer("Оригинал");
  await phone.getByRole("button", { name: /как в прошлый раз/ }).click({ timeout: 30_000 });
  await expect(phone.getByText(/Гудок — Длинный/)).toBeVisible({ timeout: 20_000 });
  await phone.getByRole("button", { name: "Остановить" }).click();
  await expect(phone.getByText("Остановлено", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Продолжить" }).click();
  await expect(phone.getByText("Музыка на месте")).toBeVisible({ timeout: 90_000 });
  expect(Object.keys(await files(phone)).filter((k) => /^Длинный.*audio/.test(k))).toHaveLength(4);
  expect(errors).toEqual([]);
  await ctx.close();
});

test("лайки сверяются между устройствами, в том числе поставленные без сети", async ({ lira, page, browser, baseURL }) => {
  test.skip(lira.phone, "оба устройства открываем сами");
  test.setTimeout(150_000);
  const wire = relay();
  const cloud = box();
  await wire(page.context());
  await cloud.on(page);
  await lira.start();
  await (await lira.add(TRACKS.slice(0, 4))).waitFor();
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
  await ctx.addInitScript(() => localStorage.setItem("lira:prefs", JSON.stringify({ introSeen: "2" })));
  await lira.open("/settings/");
  await page.getByRole("button", { name: "Передать на телефон" }).click();
  await page.getByRole("button", { name: /Показать QR-код/ }).click();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Скопировать ссылку" }).click();
  await other.goto(await page.evaluate(() => navigator.clipboard.readText()));
  await other.getByRole("button", { name: "Внутри Лиры" }).click({ timeout: 30_000 });
  await other.getByRole("button", { name: "Слушать" }).click({ timeout: 30_000 });
  await other.waitForURL((u) => u.pathname === "/"); // «Слушать» сама открывает главную
  await liked(other, "Сияние", 1);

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
  await ctx.close();
});
