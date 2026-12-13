import { expect, test } from "./lira";

const line = "[class*=_lyrics] [class*=_line][class*=_active]";

test.beforeEach(async ({ lira }) => {
  await lira.start();
  await (await lira.add()).waitFor();
  await lira.play("Сияние");
  await lira.full();
});

test("текст идёт за музыкой, а нажатие перематывает", async ({ lira, page }) => {
  if (lira.phone) await page.locator("[class*=_peek]").first().click();
  await lira.seek(7.3);
  await expect(page.locator(line)).toHaveText("Третья строка");
  await page.getByText("Четвёртая строка").last().click();
  await expect(page.locator(line)).toHaveText("Четвёртая строка");
});

test("звук: «Nightcore», «Обычный» и сброс", async ({ lira, page }) => {
  await lira.panel("Звук");
  await expect(lira.reset).toBeDisabled();
  const plain = page.getByRole("button", { name: /Обычный/ });
  const night = page.getByRole("button", { name: /Nightcore/ });
  await night.click();
  await expect(plain).toHaveAttribute("aria-pressed", "false");
  await plain.click();
  await expect(plain).toHaveAttribute("aria-pressed", "true");
  await night.click();
  await lira.reset.click();
  await expect(plain).toHaveAttribute("aria-pressed", "true");
  await expect(lira.reset).toBeDisabled();
});

test("оформление: стиль, brat и сброс", async ({ lira, page }) => {
  await lira.panel(/^Оформление/);
  await page.getByRole("button", { name: "Неон", exact: true }).click();
  await expect(lira.reset).toBeEnabled();
  await page.getByRole("button", { name: "Расширенный" }).click();
  await page.waitForTimeout(300);
  await page.getByRole("button", { name: "Обычный", exact: true }).click();
  await page.getByRole("button", { name: "brat", exact: true }).click();
  await expect(page.locator("[class*=_bratMode]")).toHaveCount(1);
  await lira.reset.click();
  await expect(page.locator("[class*=_bratMode]")).toHaveCount(0);
  await expect(lira.reset).toBeDisabled();
});

test("синхронизация: тап, отмена, сдвиг и сохранение", async ({ lira, page }) => {
  await lira.panel(/^Синхронизация/);
  const times = page.locator("[class*=_timeInput]");
  await expect(times).toHaveCount(5);
  const before = await times.first().inputValue();
  await page.keyboard.press("Enter"); // пауза
  await lira.seek(2.5);
  await page.locator("[class*=_syncRow]").first().locator("[class*=_syncNum]").click();
  await page.getByRole("button", { name: "Тап", exact: true }).click();
  await expect(times.first()).not.toHaveValue(before);
  const tapped = await times.first().inputValue();
  await page.getByTitle("Отменить (Ctrl+Z)").last().click();
  await expect(times.first()).toHaveValue(before);
  await page.getByTitle("Повторить (Ctrl+Y)").click();
  await expect(times.first()).toHaveValue(tapped);
  await times.nth(1).fill("0:05,5");
  await times.nth(1).blur();
  await page.getByTitle("Позже на 0.1 с").nth(1).click();
  await expect(times.nth(1)).toHaveValue("00:05.60");
  await page.getByTitle("Вставить строку ниже (пустая = проигрыш)").last().click();
  await expect(times).toHaveCount(6);
  await page.getByTitle("Удалить строку").last().click();
  await expect(times).toHaveCount(5);
  await page.getByLabel("Сдвиг всего текста, секунды").fill("1");
  await page.getByRole("button", { name: "Вшить" }).click();
  await expect(times.nth(1)).toHaveValue("00:06.60");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByText("Сохранено в lyrics.lrc")).toBeVisible();
  await lira.closePanel();
  await lira.panel(/^Синхронизация/);
  await expect(times.nth(1)).toHaveValue("00:06.60");
});
