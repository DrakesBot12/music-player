import { expect, test } from "./lira";

test("настройки меняются и остаются после перезапуска", async ({ lira, page }) => {
  await lira.start();
  await lira.open("/settings/");
  const eq = page.getByRole("button", { name: "Эквалайзер", exact: true });
  await page.getByRole("button", { name: "Свой", exact: true }).click();
  await page.getByRole("button", { name: "Жидкое", exact: true }).click();
  await expect(page.getByText("Вид жидкого стекла")).toBeVisible();
  await page.getByRole("button", { name: "Кассета", exact: true }).click();
  await expect(page.getByText("Цвет кассеты")).toBeVisible();
  await eq.click();
  await page.waitForTimeout(900);
  await lira.open("/settings/");
  for (const name of ["Свой", "Жидкое", "Кассета"]) await expect(page.getByRole("button", { name, exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(eq).toHaveAttribute("aria-pressed", "true");
});

test("архив библиотеки скачивается", async ({ lira, page }) => {
  await page.addInitScript(() => Object.assign(window, { showSaveFilePicker: undefined }));
  await lira.start();
  await (await lira.add()).waitFor();
  await lira.open("/settings/");
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Скачать всё в zip/ }).click()]);
  expect(file.suggestedFilename()).toContain(".zip");
});
