import type { Page } from "@playwright/test";
import { expect, test, TRACKS } from "./lira";

// Когда что-то идёт не так, Лира говорит об этом и не теряет музыку.

async function menu(page: Page, title: string, item: string) {
  await page.goto("/library/");
  await page.locator("#main-scroll").getByText(title, { exact: true }).first().click({ button: "right", timeout: 20_000 });
  await page.getByRole("menuitem", { name: item }).click();
}

test("удаление, которое не вышло, так и названо", async ({ lira, page }) => {
  await lira.start();
  await (await lira.add()).waitFor();
  await page.addInitScript(() => {
    const was = FileSystemDirectoryHandle.prototype.removeEntry;
    FileSystemDirectoryHandle.prototype.removeEntry = function (name: string, o?: FileSystemRemoveOptions) {
      return name === "Вечер" ? Promise.reject(new DOMException("занят", "NoModificationAllowedError")) : was.call(this, name, o);
    };
  });
  await menu(page, "Вечер", "Удалить из библиотеки");
  await expect(page.getByText("«Вечер» не удалилась: файл открыт в другой программе")).toBeVisible();
  await expect(page.locator("#main-scroll").getByText("Вечер", { exact: true })).toHaveCount(1);
});

test("песни, которые не записались при добавлении, названы", async ({ lira, page }) => {
  await lira.start();
  await page.addInitScript(() => {
    const was = FileSystemDirectoryHandle.prototype.getDirectoryHandle;
    FileSystemDirectoryHandle.prototype.getDirectoryHandle = function (name: string, o?: FileSystemGetDirectoryOptions) {
      return name === "Вечер" && o?.create ? Promise.reject(new DOMException("нет места", "QuotaExceededError")) : was.call(this, name, o);
    };
  });
  await lira.open("/library/");
  await page.locator("input[type=file][multiple]:not([webkitdirectory])").first().setInputFiles(TRACKS);
  await expect(page.getByText(/Добавлено треков: 2 · не записались: Город - Вечер\.wav/)).toBeVisible({ timeout: 30_000 });
});

test("испорченный файл не останавливает музыку", async ({ lira, page }) => {
  await lira.start();
  await (await lira.add()).waitFor();
  await (await lira.add([{ name: "Сломан - Шум.wav", mimeType: "audio/wav", buffer: Buffer.from("это не звук ".repeat(400)) }])).waitFor();
  await lira.open("/library/");
  const row = page.locator("#main-scroll").getByText("Шум", { exact: true }).first();
  await (lira.phone ? row.tap() : row.dblclick());
  await expect(page.getByText(/«Шум» не играет: .*Включаю следующую/)).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => lira.title(), { timeout: 15_000 }).not.toBe("Шум");
  await expect.poll(() => page.evaluate(() => (window as unknown as { __audio: HTMLAudioElement[] }).__audio.some((a) => !a.paused)), { timeout: 15_000 }).toBe(true);
});

test("другая библиотека, пока читается прежняя: чужие песни в неё не попадают", async ({ lira, page }) => {
  await lira.start();
  await (await lira.add()).waitFor();
  await page.addInitScript(() => {
    // «папка на устройстве» — пустая папка рядом
    Object.assign(window, { showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle("other", { create: true }) });
    if (!sessionStorage.getItem("slow")) return;
    const was = FileSystemFileHandle.prototype.getFile;
    FileSystemFileHandle.prototype.getFile = async function () {
      if (this.name === "track.json") await new Promise((ok) => setTimeout(ok, 4000));
      return was.call(this);
    };
  });
  await page.evaluate(() => sessionStorage.setItem("slow", "1"));
  await page.goto("/settings/");
  await page.getByRole("button", { name: "Другая библиотека" }).click();
  await page.getByRole("button", { name: /Выбрать папку на устройстве/ }).click();
  await page.getByRole("link", { name: "Треки" }).first().click();
  await page.waitForTimeout(9000);
  await expect(page.locator("#main-scroll").getByText("Сияние", { exact: true })).toHaveCount(0);
});

test("папка, которая не прочиталась, названа", async ({ lira, page }) => {
  await lira.start();
  await (await lira.add()).waitFor();
  await page.addInitScript(() => {
    const was = FileSystemDirectoryHandle.prototype.values;
    FileSystemDirectoryHandle.prototype.values = function () {
      if (this.name !== "Снег") return was.call(this);
      return (async function* () {
        throw new DOMException("не читается", "NotReadableError");
      })() as ReturnType<typeof was>;
    };
  });
  await page.reload();
  await expect(page.getByText("Не прочитались папки: «Снег». Их песен нет в списке, файлы на месте")).toBeVisible({ timeout: 20_000 });
});

test("о новой версии говорит, но не перезагружает сама", async ({ lira, page }) => {
  await lira.start();
  await page.route("**/sw.js", (r) => r.fulfill({ contentType: "text/javascript", body: 'const VERSION = "lira-v999";\nconst APP = "9.9.9";' }));
  await lira.open("/library/");
  await page.evaluate(() => Object.assign(window, { stay: true }));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByText("Вышла Лира 9.9.9. Обновится сама при следующем запуске")).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => "stay" in window)).toBe(true);
  await page.getByRole("button", { name: "Обновить" }).click();
  await expect.poll(() => page.evaluate(() => "stay" in window)).toBe(false);
});

test("закрыли сразу после лайка и нового плейлиста — ничего не пропало", async ({ lira, page }) => {
  test.skip(lira.phone, "клавиши и правый щелчок — на компьютере");
  await lira.start();
  await (await lira.add()).waitFor();
  // плейлист — первое, что попадает в library.json: его ещё нет на диске
  await page.locator("#main-scroll").getByText("Вечер", { exact: true }).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Добавить в плейлист", exact: true }).hover();
  await page.getByRole("menuitem", { name: "Новый плейлист", exact: true }).click();
  await page.reload();
  await lira.play("Снег");
  await page.keyboard.press("KeyL");
  await page.reload();
  await lira.open("/liked/");
  await expect(page.locator("#main-scroll").getByText("Снег", { exact: true })).toHaveCount(1);
  await lira.open("/playlists/");
  await expect(page.locator("#main-scroll").getByText("Вечер", { exact: true })).toHaveCount(1);
});
