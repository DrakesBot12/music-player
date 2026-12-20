import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";
import { Lira } from "./lira";

// Провайдер не пускает к сайту: соединение есть, а ответа нет. Сохранённая Лира должна открыться сама.
test("сеть молчит: Лира и разделы открываются из сохранённого", async ({ browser, baseURL }, info) => {
  let silent = false;
  const proxy = createServer((q, r) => {
    if (silent) return; // висим, как настоящая блокировка
    request(baseURL + q.url!, { method: q.method, headers: q.headers }, (a) => a.pipe(r.writeHead(a.statusCode!, a.headers))).end();
  }).listen(0);
  const site = `http://localhost:${(proxy.address() as AddressInfo).port}`;
  const ctx = await browser.newContext({ baseURL: site, serviceWorkers: "allow" });
  await ctx.route((u) => !u.href.startsWith(site) && u.protocol.startsWith("http"), (r) =>
    r.request().url().includes("supabase") ? r.fulfill({ json: [], headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" } }) : r.abort(),
  );
  const first = await ctx.newPage();
  first.on("dialog", (d) => d.accept());
  await new Lira(first, info.project.name === "phone").start();
  await first.goto("/");
  await first.waitForFunction(async () => !!navigator.serviceWorker.controller && !!(await caches.match("/settings/index.txt")), null, { timeout: 30_000 });
  await first.reload(); // файлы самой страницы попадают в сохранённое
  await first.waitForTimeout(1500);
  await first.close();

  silent = true;
  proxy.closeAllConnections();
  const page = await ctx.newPage();
  const t = Date.now();
  await page.goto("/", { waitUntil: "commit" });
  await expect(page.locator("#main-scroll")).toBeVisible({ timeout: 15_000 });
  expect(Date.now() - t).toBeLessThan(6000);

  await page.evaluate(() => Object.assign(window, { same: true }));
  let went = 0;
  for (const path of ["/library/", "/liked/", "/playlists/", "/settings/"]) {
    const link = page.locator(`a[href="${path}"]`).filter({ visible: true }).first();
    if (!(await link.count())) continue;
    await link.click();
    await page.waitForURL(site + path, { timeout: 6000, waitUntil: "commit" });
    went++;
  }
  expect(went).toBeGreaterThan(1);
  // переход без перезагрузки: музыка не прервалась бы
  expect(await page.evaluate(() => (window as unknown as { same?: boolean }).same)).toBe(true);
  await ctx.close();
  proxy.closeAllConnections();
  proxy.close();
});
