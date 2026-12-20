import type { Page } from "@playwright/test";
import { expect, test, tone } from "./lira";

const ID = "11111111-2222-4333-8444-555555555555";
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
const until = Math.floor(Date.now() / 1000) + 3600;
const TOKEN = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: "owner", exp: until, role: "authenticated" })}.x`;

/** Поддельное облако: строки и адреса отдаёт только вошедшему, как настоящее */
async function cloud(page: Page) {
  const seen = { open: 0, strangerAsked: [] as string[] };
  await page.route(/supabase\.co\//, async (route) => {
    const r = route.request();
    const url = new URL(r.url());
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body, headers: cors });
    if (r.method() === "OPTIONS") return route.fulfill({ status: 200, headers: cors });
    const owner = r.headers().authorization === `Bearer ${TOKEN}`;
    const path = url.pathname;
    if (path.endsWith("/auth/v1/token")) {
      if (r.postDataJSON().password !== "верный") return json({ code: "invalid_credentials", msg: "Invalid login credentials" }, 400);
      const user = { id: "owner", aud: "authenticated", role: "authenticated", email: "owner@example.com", app_metadata: {}, user_metadata: {}, created_at: "" };
      return json({ access_token: TOKEN, token_type: "bearer", expires_in: 3600, expires_at: until, refresh_token: "r", user });
    }
    if (path.endsWith("/auth/v1/logout")) return json({}, 204);
    if (path.includes("/object/public/")) seen.open++;
    if (path.includes("/object/sign/") && r.method() === "GET") return route.fulfill({ body: tone(220), contentType: "audio/wav", headers: cors });
    if (!owner) seen.strangerAsked.push(path);
    if (path.endsWith("/rpc/is_admin")) return json(owner);
    if (path.endsWith("/rest/v1/shared")) return json(owner ? [{ data: { playlists: [] }, updated_at: "2026-01-01" }] : []);
    if (path.endsWith("/rest/v1/tracks")) {
      const row = { id: ID, meta: { title: "Облачная", artist: "Полярные", addedAt: 1 }, audio_file: "audio.wav", cover_file: null, background_file: null, has_lyrics: false, has_plain: false, rev: 5 };
      return json(owner && !url.searchParams.get("ready")?.includes("false") ? [row] : []);
    }
    if (path.includes("/object/sign/tracks")) {
      if (!owner) return json({ message: "Object not found" }, 400);
      return json((r.postDataJSON().paths as string[]).map((p) => ({ path: p, signedURL: `/object/sign/tracks/${p}?token=t`, error: null })));
    }
    return json([]);
  });
  return seen;
}

test("облако: чужому закрыто, владельцу открыто, после выхода снова закрыто", async ({ page }) => {
  const seen = await cloud(page);
  await page.addInitScript(() => localStorage.setItem("lira:prefs", JSON.stringify({ introSeen: "2" })));
  await page.goto("/");
  const enter = page.getByRole("button", { name: "Вход для владельца" });
  await expect(page.getByRole("heading", { name: "Где будет музыка?" })).toBeVisible({ timeout: 30_000 });
  expect(seen.strangerAsked).toEqual([]);

  await enter.click();
  await page.getByPlaceholder("Почта").fill("owner@example.com");
  await page.getByPlaceholder("Пароль").fill("не тот");
  await page.getByRole("button", { name: "Войти" }).click();
  await expect(page.getByText("Неверная почта или пароль")).toBeVisible();
  await page.getByPlaceholder("Пароль").fill("верный");
  await page.getByRole("button", { name: "Войти" }).click();
  await expect(page.locator("#main-scroll")).toBeVisible();

  // открывается сразу и в следующий раз, а песня идёт по временному адресу
  await page.goto("/library/");
  const row = page.locator("#main-scroll").getByText("Облачная", { exact: true }).first();
  await expect(row).toBeVisible();
  const song = page.waitForRequest(/object\/sign\/tracks\/.*audio\.wav\?token=t/);
  await (page.viewportSize()!.width < 860 ? row.tap() : row.dblclick());
  await song;
  expect(seen.open).toBe(0);

  await page.goto("/admin/");
  await page.getByRole("button", { name: "Выйти" }).click();
  await expect(enter).toBeVisible();
  await page.goto("/library/");
  await expect(enter).toBeVisible();
  await expect(page.getByText("Облачная")).toHaveCount(0);
  // на устройстве не осталось ни списка, ни адресов
  const left = await page.evaluate(
    () =>
      new Promise<string[]>((ok) => {
        const q = indexedDB.open("keyval-store");
        q.onsuccess = () => {
          const k = q.result.transaction("keyval").objectStore("keyval").getAllKeys();
          k.onsuccess = () => ok(k.result.map(String));
        };
      }),
  );
  expect(left.filter((k) => /index:cloud|cloud-links/.test(k))).toEqual([]);
});
