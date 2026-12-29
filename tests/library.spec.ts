import { readFileSync } from "node:fs";
import { expect, test, tone, TRACKS } from "./lira";

test("импорт, повторы и перезапуск", async ({ lira, page }) => {
  await lira.start();
  await expect(await lira.add()).toContainText("Добавлено треков: 3");
  await expect(await lira.add()).toContainText("повторы пропущены: 3");
  await lira.open("/library/");
  for (const name of ["Сияние", "Вечер", "Снег"]) await expect(page.locator("#main-scroll").getByText(name, { exact: true })).toHaveCount(1);
});

test("название и исполнитель определяют повтор без сравнения длительности", async ({ lira, page }) => {
  await lira.start();
  await expect(await lira.add(TRACKS.slice(0, 1))).toContainText("Добавлено треков: 1");
  await expect(await lira.add([{ ...TRACKS[0], buffer: tone(220, 3) }])).toContainText("повторы пропущены: 1");
  await lira.open("/library/");
  await expect(page.locator("#main-scroll").getByText("Сияние", { exact: true })).toHaveCount(1);
});

test("раскладка loose-файлов загружает их только после подтверждения", async ({ lira, page }) => {
  await lira.start();
  const files = TRACKS.slice(0, 2).map(({ name, buffer }) => ({ name, base64: buffer.toString("base64") }));
  await page.evaluate(async (loose) => {
    const opfs = await navigator.storage.getDirectory();
    const root = await opfs.getDirectoryHandle("library");
    for (const file of loose) {
      const handle = await root.getFileHandle(file.name, { create: true });
      const writable = await handle.createWritable();
      const binary = atob(file.base64);
      await writable.write(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
      await writable.close();
    }
    const prototype = FileSystemFileHandle.prototype;
    const getFile = prototype.getFile;
    Object.defineProperty(prototype, "getFile", {
      configurable: true,
      value: function (this: FileSystemFileHandle) {
        if (loose.some((file) => file.name === this.name)) {
          const target = window as Window & { looseReads?: number };
          target.looseReads = (target.looseReads ?? 0) + 1;
        }
        return getFile.call(this);
      },
    });
  }, files);

  await page.locator('a[href="/library/"]').first().click();
  await expect(page.locator("#main-scroll")).toBeVisible();
  if (lira.phone) {
    await page.locator('a[href="/settings/"]').first().click();
    await page.getByRole("button", { name: "Перечитать", exact: true }).click();
  } else await page.getByRole("button", { name: "Перечитать папку" }).click();
  const organize = page.getByRole("button", { name: "Да, разложить" });
  await expect(organize).toBeVisible();
  expect(await page.evaluate(() => (window as Window & { looseReads?: number }).looseReads ?? 0)).toBe(0);
  await organize.click();
  await expect(page.getByText(/Разложено треков: 1/)).toBeVisible();
  expect(await page.evaluate(() => (window as Window & { looseReads?: number }).looseReads)).toBe(2);
  expect(
    await page.evaluate(async () => {
      const root = await (await navigator.storage.getDirectory()).getDirectoryHandle("library");
      const files = await root.getDirectoryHandle("Сияние");
      return {
        originalAudioExists: await root.getFileHandle("Полярные - Сияние.wav").then(() => true, () => false),
        originalLyricsExists: await root.getFileHandle("Полярные - Сияние.lrc").then(() => true, () => false),
        audioExists: await files.getFileHandle("audio.wav").then(() => true, () => false),
        lyricsExists: await files.getFileHandle("lyrics.lrc").then(() => true, () => false),
      };
    }),
  ).toEqual({
    originalAudioExists: false,
    originalLyricsExists: false,
    audioExists: true,
    lyricsExists: true,
  });
});

test("очередь, пауза и «Нравится»", async ({ lira, page }) => {
  await lira.start();
  await (await lira.add()).waitFor();
  await lira.play("Сияние");
  await expect.poll(() => lira.state()).toBe("playing");
  await page.keyboard.press("Shift+ArrowRight");
  await expect.poll(() => lira.title()).not.toBe("Сияние");
  await page.waitForTimeout(500);
  await page.keyboard.press("Shift+ArrowLeft");
  await expect.poll(() => lira.title()).toBe("Сияние");
  await page.keyboard.press("Space");
  await expect.poll(() => lira.state()).toBe("paused");
  await page.keyboard.press("KeyL");
  await page.waitForTimeout(600);
  await lira.open("/liked/");
  await expect(page.locator("#main-scroll").getByText("Сияние", { exact: true }).first()).toBeVisible();
  await expect(page.locator("#main-scroll").getByText("Вечер", { exact: true })).toHaveCount(0);
});

test("трек доиграл — включается следующий", async ({ lira }) => {
  await lira.start();
  await (await lira.add()).waitFor();
  await lira.play("Вечер");
  await lira.seek(22.8);
  await expect.poll(() => lira.title(), { timeout: 10_000 }).not.toBe("Вечер");
  await expect.poll(() => lira.state()).toBe("playing");
});

test("все страницы открываются", async ({ lira, page }) => {
  await lira.start();
  await (await lira.add(TRACKS.slice(0, 2))).waitFor();
  for (const p of ["/", "/search/", "/library/", "/liked/", "/playlists/", "/history/", "/year/", "/settings/", "/admin/"]) {
    await page.goto(p);
    await expect(page.locator("body")).toContainText(/\p{L}{4,}/u);
    await page.waitForTimeout(500);
  }
});

test("журнал: прослушивание и лайк попадают в статистику", async ({ lira, page }) => {
  test.skip(lira.phone, "на телефоне статистика не собирается");
  await lira.start();
  await (await lira.add()).waitFor();
  await lira.play("Сияние");
  await page.keyboard.press("KeyL");
  await page.waitForTimeout(3500);
  await page.keyboard.press("Space");
  await page.waitForTimeout(600);
  await lira.open("/settings/");
  const save = page.locator("#stats").getByRole("button", { name: /Скачать/ });
  const [file] = await Promise.all([page.waitForEvent("download"), save.click()]);
  const csv = readFileSync(await file.path(), "utf8");
  expect(csv).toContain('"добавил трек";"Вечер";"Город"');
  expect(csv).toContain('"лайк";"Сияние";"Полярные"');
  expect(csv).toMatch(/"слушал";"Сияние";"Полярные";"";"[2-9]";"24"/);
  await page.locator("#stats").getByRole("button", { name: /Стереть/ }).click();
  await expect(page.getByText("Статистика стёрта")).toBeVisible();
});

test("пустой library.json — не «повреждён»", async ({ lira, page }) => {
  await lira.start();
  await (await lira.add()).waitFor();
  await lira.play("Сияние");
  await page.waitForTimeout(1500);
  const write = (text: string) =>
    page.evaluate(async (text) => {
      type Dir = FileSystemDirectoryHandle & { values(): AsyncIterable<FileSystemHandle> };
      const root = (await navigator.storage.getDirectory()) as Dir;
      const dirs: Dir[] = [root];
      let wrote = 0;
      for (const d of dirs)
        for await (const h of d.values()) {
          if (h.kind === "directory") dirs.push(h as Dir);
          else if (h.name === "library.json") {
            const w = await (h as FileSystemFileHandle).createWritable();
            await w.write(text);
            await w.close();
            wrote++;
          }
        }
      return wrote;
    }, text);
  expect(await write("")).toBe(1);
  await lira.open("/library/");
  await expect(page.getByText(/library\.json повреждён/)).toBeHidden();
  // а по-настоящему битый по-прежнему откладываем
  expect(await write('{"liked": [')).toBe(1);
  await lira.open("/library/");
  await expect(page.getByText(/library\.json повреждён/)).toBeVisible();
});

test("стрелки «назад» и «вперёд»", async ({ lira, page }) => {
  await lira.start();
  await lira.open("/playlists/");
  const back = page.getByRole("button", { name: "Назад", exact: true });
  const forward = page.getByRole("button", { name: "Вперёд", exact: true });
  const add = page.getByRole("button", { name: "Новый плейлист" }).first();
  // на страницах из меню стрелок нет, внутри плейлиста — есть; «вперёд» только на компьютере
  await add.click();
  await expect(back).toBeHidden();
  await page.locator('#main-scroll a[href^="/playlist/"]').first().click();
  await page.waitForURL("**/playlist/?id=*");
  await expect(back).toBeVisible();
  if (lira.phone) await expect(forward).toBeHidden();
  else await expect(forward).toBeDisabled();
  await back.click();
  await page.waitForURL("**/playlists/");
  await expect(back).toBeHidden();
});
