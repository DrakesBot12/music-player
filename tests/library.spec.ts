import { readFileSync } from "node:fs";
import { expect, test, TRACKS } from "./lira";

test("импорт, повторы и перезапуск", async ({ lira, page }) => {
  await lira.start();
  await expect(await lira.add()).toContainText("Добавлено треков: 3");
  await expect(await lira.add()).toContainText("повторы пропущены: 3");
  await lira.open("/library/");
  for (const name of ["Сияние", "Вечер", "Снег"]) await expect(page.locator("#main-scroll").getByText(name, { exact: true })).toHaveCount(1);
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
