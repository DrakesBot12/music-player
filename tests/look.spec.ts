import { expect, test } from "./lira";

// Внешний вид до и после правок. Эталоны у каждого свои (шрифты и видеокарта разные), в git не лежат:
// npx playwright test look --update-snapshots — на прежней сборке, потом npm test — на новой.
const opts = { animations: "disabled", stylePath: "tests/still.css", maxDiffPixelRatio: 0.002 } as const;

test("страницы выглядят как раньше", async ({ lira, page }) => {
  await lira.start({ themeMode: "brand", deck: "none" });
  await (await lira.add()).waitFor();
  await page.waitForTimeout(4500);
  for (const name of ["library", "settings", "playlists"]) {
    await lira.open(`/${name}/`);
    await page.waitForTimeout(800);
    await expect(page).toHaveScreenshot(`${name}.png`, opts);
  }
});

test("плеер и вкладки выглядят как раньше", async ({ lira, page }) => {
  await lira.start({ themeMode: "brand" });
  await (await lira.add()).waitFor();
  await lira.play("Сияние");
  await page.keyboard.press("Space");
  await lira.seek(7.3);
  await page.waitForTimeout(4500);
  await lira.full();
  await expect(page).toHaveScreenshot("full.png", opts);
  for (const [name, file] of [
    [/^Оформление/, "style"],
    [/^Синхронизация/, "sync"],
    ["Фон", "background"],
    ["Звук", "sound"],
  ] as const) {
    await lira.panel(name);
    await expect(page.locator("[class$=_drawerBody]")).toHaveScreenshot(`${file}.png`, opts);
    await lira.closePanel();
  }
});

test("редактор наклеек выглядит как раньше", async ({ lira, page }) => {
  await lira.start({ themeMode: "brand", deck: "cassette", cassetteDrops: false });
  await (await lira.add()).waitFor();
  await lira.play("Сияние");
  await page.keyboard.press("Space");
  await lira.open("/");
  await page.waitForTimeout(5000);
  await page.getByTitle("Наклейки и рисунки на кассете").first().click();
  await page.waitForTimeout(700);
  const ed = page.getByRole("dialog", { name: "Наклейки на кассете" });
  for (const tab of ["Наклейки", "Эмодзи", "Надписи", "Рисунок"]) {
    await ed.getByRole("button", { name: tab, exact: true }).click();
    await expect(page).toHaveScreenshot(`stickers-${tab}.png`, opts);
  }
});
