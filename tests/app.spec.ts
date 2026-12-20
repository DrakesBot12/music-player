import type { Page } from "@playwright/test";
import { expect, test, TRACKS } from "./lira";

// Приложение для Android (android/): вместо телефона — папка в памяти с теми же ответами, что у оболочки.
const KEY = "ключ+/=";
type Node = { name: string; dir: boolean; body: Buffer; parent: string };

async function fakePhone(page: Page) {
  const files = new Map<string, Node>([["root", { name: "Лира", dir: true, body: Buffer.alloc(0), parent: "" }]]);
  const writing = new Map<number, string>();
  const saved: { name: string; size: number }[] = [];
  let n = 0;
  const row = (uri: string) => ({ uri, name: files.get(uri)!.name, dir: files.get(uri)!.dir, size: files.get(uri)!.body.length, at: 1 });
  const parts = (id: number) =>
    page.evaluate((id) => {
      const all = (window as unknown as { __parts: Record<number, string[]> }).__parts;
      const got = all[id] ?? [];
      delete all[id];
      return got;
    }, id);
  const drop = (uri: string) => {
    for (const [u, f] of files) if (f.parent === uri) drop(u);
    files.delete(uri);
  };
  const ops: Record<string, (uri: string, name: string) => unknown> = {
    allowed: (uri) => files.has(uri),
    list: (uri) => [...files].filter(([, f]) => f.parent === uri).map(([u]) => row(u)),
    file: (uri, name) => make(uri, name, false),
    dir: (uri, name) => make(uri, name, true),
    remove: (uri) => (drop(uri), true),
    write: (uri) => (writing.set(++n, uri), n),
    save: (_, name) => (writing.set(++n, `save:${name}`), n),
    close: async (_, id) => {
      files.get(writing.get(+id)!)!.body = Buffer.concat((await parts(+id)).map((p) => Buffer.from(p, "base64")));
      return true;
    },
    saved: async (_, id) => {
      const size = (await parts(+id)).reduce((s, p) => s + Buffer.from(p, "base64").length, 0);
      return saved.push({ name: writing.get(+id)!.slice(5), size });
    },
  };
  const make = (uri: string, name: string, dir: boolean) => {
    // телефон не пишет поверх, а заводит «имя (1)» — Лира не должна до этого доводить
    expect([...files.values()].some((f) => f.parent === uri && f.name === name), `второй раз создаётся ${name}`).toBe(false);
    const u = `doc${++n}`;
    files.set(u, { name, dir, body: Buffer.alloc(0), parent: uri });
    return row(u);
  };
  await page.route("**/_lira/**", async (r) => {
    const u = new URL(r.request().url());
    const q = u.searchParams;
    if (u.pathname === "/_lira/key") return r.fulfill({ body: KEY });
    expect(q.get("k")).toBe(KEY);
    if (u.pathname === "/_lira/file") {
      const f = files.get(q.get("uri")!);
      return f ? r.fulfill({ body: f.body, contentType: "application/octet-stream" }) : r.fulfill({ status: 404 });
    }
    return r.fulfill({ json: { ok: await ops[q.get("op")!](q.get("uri") ?? "", q.get("name") ?? "") } });
  });
  await page.addInitScript(() => {
    const parts: Record<number, string[]> = {};
    const log: Record<string, unknown>[] = [];
    const event = (name: string, v: unknown) => (window as unknown as { __liraApp: (n: string, v: unknown) => void }).__liraApp(name, v);
    Object.assign(window, {
      __parts: parts,
      __media: log,
      LiraApp: {
        write: (_: string, id: number, p: string) => ((parts[id] ??= []).push(p), '{"ok":true}'),
        pick: () => (setTimeout(() => event("folder", { uri: "root", name: "Лира", dir: true, size: 0, at: 0 }), 50), '{"ok":true}'),
        media: (_: string, m: string) => (log.push(JSON.parse(m)), '{"ok":true}'),
        hold: () => '{"ok":true}',
        color: () => '{"ok":true}',
        version: () => 1,
      },
    });
  });
  return { files, saved };
}

test("приложение для Android: папка без вопросов, шторка и загрузки", async ({ lira, page }) => {
  const phone = await fakePhone(page);
  await page.addInitScript(() => localStorage.setItem("lira:prefs", JSON.stringify({ introSeen: "2" })));
  await page.goto("/settings/");
  const choose = page.getByRole("button", { name: "Выбрать папку на устройстве" });
  const other = page.getByRole("button", { name: "Другая библиотека" });
  await expect(choose.or(other)).toBeVisible({ timeout: 30_000 });
  if (await other.isVisible()) await other.click();
  await choose.click();
  await page.waitForTimeout(800);
  await (await lira.add()).waitFor();
  // звук дошёл до папки целиком
  const sound = TRACKS.find((t) => t.name.includes("Вечер"))!.buffer;
  expect([...phone.files.values()].some((f) => f.body.equals(sound))).toBe(true);

  // перезапуск: папка открывается сама, трек играет и виден на шторке
  await lira.play("Сияние");
  const sent = () => page.evaluate(() => (window as unknown as { __media: Record<string, unknown>[] }).__media);
  await expect.poll(async () => (await sent()).some((m) => m.title === "Сияние" && m.artist === "Полярные")).toBe(true);
  await expect.poll(async () => (await sent()).filter((m) => "playing" in m).at(-1)?.playing).toBe(true);
  await expect.poll(() => [...phone.files.values()].find((f) => f.name === "library.json")?.body.toString() ?? "").toContain("history");
  await page.waitForTimeout(3000);
  expect((await sent()).filter((m) => "position" in m).length).toBeLessThan(6); // не четыре раза в секунду

  // кнопки шторки
  const press = (a: string) => page.evaluate((a) => (window as unknown as { __liraApp: (n: string, v: object) => void }).__liraApp("media", { [a]: 0 }), a);
  await press("pause");
  await expect.poll(() => lira.state()).toBe("paused");
  await press("play");
  await expect.poll(() => lira.state()).toBe("playing");
  await press("nexttrack");
  await expect.poll(() => lira.title()).not.toBe("Сияние");

  await lira.open("/settings/");
  await page.getByRole("button", { name: /Скачать всё в zip/ }).click();
  await expect.poll(() => phone.saved[0]?.name).toContain(".zip");
  expect(phone.saved[0].size).toBeGreaterThan(sound.length);
});
