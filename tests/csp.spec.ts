import { expect, test, TRACKS } from "./lira";

// Защита страниц (CSP вписывает scripts/postexport.mjs): обычная работа Лиры в неё не упирается,
// а код облака не грузится, пока облако не нужно.
test("защита страниц не мешает: разделы, песня, Настройки", async ({ lira, page }) => {
  const blocked: string[] = [];
  page.on("console", (m) => {
    if (/Content Security Policy/i.test(m.text())) blocked.push(m.text().slice(0, 300));
  });
  const loaded: string[] = [];
  page.on("response", (r) => loaded.push(r.url()));

  await lira.start();
  await (await lira.add(TRACKS)).waitFor();
  for (const path of ["/", "/search/", "/library/", "/liked/", "/playlists/", "/history/", "/year/", "/settings/"]) {
    await lira.open(path);
    await expect(page.locator("#main-scroll")).toBeVisible();
  }
  await lira.play("Снег");
  await lira.open("/settings/");
  await page.getByRole("button", { name: "Скопировать отчёт" }).click();
  await expect(page.getByText(/Отчёт скопирован|Скопировать не вышло/)).toBeVisible();

  expect(blocked, "защита ничего не запретила").toEqual([]);
  // в странице правило на месте
  expect(await page.locator('meta[http-equiv="Content-Security-Policy"]').count()).toBe(1);
  // без входа в облако его код (supabase) не скачивается
  const code = await Promise.all(loaded.filter((u) => u.includes("/_next/static/chunks/")).map((u) => page.request.get(u).then((r) => r.text())));
  expect(code.some((c) => c.includes("realtime-js") || c.includes("@supabase/")), "код облака не скачан").toBe(false);
});
