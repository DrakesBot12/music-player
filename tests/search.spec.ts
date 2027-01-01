import { expect, test, TRACKS } from "./lira";

test("интернет дополняет локальный поиск; выбранный клип открывается в карточке", async ({ lira, page }) => {
  await lira.start();
  await (await lira.add(TRACKS)).waitFor();
  await lira.open("/search/");
  await expect(page.getByRole("heading", { name: "Что послушать" })).toBeVisible();

  const query = page.getByRole("textbox", { name: /Поиск треков/ });
  await query.fill("Сияние");
  await page.getByRole("tab", { name: "Треки" }).click();
  await expect(page.locator("#main-scroll").getByText("Сияние", { exact: true }).first()).toBeVisible();

  await page.getByRole("button", { name: "В интернете" }).click();
  await page.getByRole("tab", { name: "Клипы" }).click();
  await page.getByRole("button", { name: "Искать" }).click();
  await expect(page.getByText("Нужен ключ для поиска YouTube", { exact: true })).toBeVisible();

  await page.route("https://www.googleapis.com/youtube/v3/search**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        items: [{
          id: { videoId: "abcdefghijk" },
          snippet: {
            title: "Сияние — официальный клип",
            channelTitle: "Полярные",
            description: "",
            thumbnails: { high: { url: "https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg" } },
          },
        }],
      }),
    }),
  );
  await page.getByRole("textbox", { name: "Ключ YouTube Data API v3" }).fill("AIza1234567890abcdef1234567890");
  await page.getByRole("button", { name: "Сохранить в этом браузере" }).click();
  await page.getByRole("button", { name: "Искать клипы" }).click();
  const playClip = page.getByRole("button", { name: "Воспроизвести: Сияние — официальный клип" });
  await expect(playClip).toBeVisible();
  await playClip.click();
  await expect(page.locator('iframe[title="Сияние — официальный клип"]')).toHaveAttribute(
    "src",
    "https://www.youtube-nocookie.com/embed/abcdefghijk?autoplay=1&rel=0",
  );
});

test("оценка «не нравится» хранится отдельно и её можно снять", async ({ lira, page }) => {
  await lira.start();
  await (await lira.add(TRACKS)).waitFor();
  await lira.open("/library/");
  await page.getByText("Сияние", { exact: true }).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Не нравится" }).click();

  await lira.open("/liked/");
  await page.getByRole("tab", { name: "Не нравится" }).click();
  const row = page.locator("#main-scroll").getByText("Сияние", { exact: true }).first();
  await expect(row).toBeVisible();
  await page.getByRole("checkbox", { name: "Выбрать Сияние" }).check();
  await page.getByRole("button", { name: /Убрать оценку/ }).click();
  await expect(page.getByText("Нет треков с оценкой «Не нравится»")).toBeVisible();
});
