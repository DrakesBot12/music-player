import { test as base, expect, type Locator, type Page } from "@playwright/test";

/** Короткий тон в WAV: настоящая музыка в проекте не лежит */
export function tone(hz: number, seconds = 24, rate = 8000) {
  const n = rate * seconds;
  const b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((i * hz * 2 * Math.PI) / rate) * 6000), 44 + i * 2);
  return b;
}

const LRC = `[00:01.00]Первая строка
[00:04.00]Вторая строка
[00:07.00]Третья строка
[00:10.00]Четвёртая строка
[00:13.00]Пятая строка`;

const track = (artist: string, title: string, hz: number, lrc = "") => [
  { name: `${artist} - ${title}.wav`, mimeType: "audio/wav", buffer: tone(hz) },
  ...(lrc ? [{ name: `${artist} - ${title}.lrc`, mimeType: "text/plain", buffer: Buffer.from(lrc) }] : []),
];

export const TRACKS = [...track("Полярные", "Сияние", 220, LRC), ...track("Город", "Вечер", 330), ...track("Мята", "Снег", 440)];

export class Lira {
  constructor(
    readonly page: Page,
    readonly phone: boolean,
  ) {}

  /** Своя пустая библиотека внутри браузера */
  async start(prefs: object = {}) {
    await this.page.addInitScript((p) => {
      if (!localStorage.getItem("lira:prefs")) localStorage.setItem("lira:prefs", JSON.stringify({ introSeen: "2", ...p }));
      const made: HTMLAudioElement[] = [];
      const Plain = window.Audio;
      window.Audio = function (src?: string) {
        const a = new Plain(src);
        made.push(a);
        return a;
      } as unknown as typeof Audio;
      Object.assign(window, { __audio: made });
    }, prefs);
    await this.page.goto("/settings/");
    const inside = this.page.getByRole("button", { name: /Хранить внутри браузера/ });
    const other = this.page.getByRole("button", { name: "Другая библиотека" });
    await expect(inside.or(other)).toBeVisible({ timeout: 30_000 });
    if (await other.isVisible()) await other.click();
    await inside.click();
    await this.page.waitForTimeout(800);
  }

  async add(files = TRACKS) {
    await this.open("/library/");
    await this.page.locator("input[type=file][multiple]:not([webkitdirectory])").first().setInputFiles(files, { timeout: 60_000 });
    return this.page.getByText(/Добавлено треков: \d+/).first();
  }

  async open(path: string) {
    await this.page.goto(path);
    await expect(this.page.locator("#main-scroll")).toBeVisible();
    await this.page.waitForTimeout(700);
  }

  async play(title: string) {
    await this.open("/library/");
    const row = this.page.locator("#main-scroll").getByText(title, { exact: true }).first();
    await (this.phone ? row.tap() : row.dblclick());
    await expect.poll(() => this.title()).toBe(title);
  }

  /** Полноэкранный плеер */
  async full() {
    if (this.phone) await this.page.locator("[class*=_mini]").first().click({ position: { x: 150, y: 20 } });
    else await this.page.keyboard.press("KeyF");
    await this.page.waitForTimeout(1300);
  }

  /** Кнопки плеера прячутся сами — показать */
  async wake() {
    if (this.phone) {
      if (await this.page.locator("[class*=_noChrome]").count()) await this.page.touchscreen.tap(60, 25);
    } else {
      await this.page.mouse.move(600, 80);
      await this.page.mouse.move(640, 90);
    }
    await this.page.waitForTimeout(250);
  }

  async panel(name: string | RegExp) {
    await this.wake();
    await this.page.getByRole("button", { name: "Настроить", exact: true }).last().click();
    await this.page.getByRole("menuitem", { name, exact: typeof name === "string" }).click();
    await this.page.waitForTimeout(600);
  }

  async closePanel() {
    await this.page.locator("[class$=_drawerHead] [aria-label=Закрыть]").click();
    await this.page.waitForTimeout(500);
  }

  get reset() {
    return this.page.locator("[class$=_resetSlot] button");
  }

  title() {
    return this.page.evaluate(() => navigator.mediaSession.metadata?.title);
  }

  state() {
    return this.page.evaluate(() => navigator.mediaSession.playbackState);
  }

  seek(t: number) {
    return this.page.evaluate((t) => {
      const all = (window as unknown as { __audio: HTMLAudioElement[] }).__audio;
      const a = all.find((x) => !x.paused) ?? all[0];
      a.currentTime = t;
    }, t);
  }

  async drag(from: [number, number], to: [number, number]) {
    const m = this.page.mouse;
    await m.move(...from);
    await m.down();
    for (let i = 1; i <= 8; i++) await m.move(from[0] + ((to[0] - from[0]) * i) / 8, from[1] + ((to[1] - from[1]) * i) / 8);
    await m.up();
    await this.page.waitForTimeout(120);
  }
}

export async function center(l: Locator): Promise<[number, number]> {
  const r = (await l.boundingBox())!;
  return [r.x + r.width / 2, r.y + r.height / 2];
}

/** Страница без интернета; любая ошибка на ней — провал проверки */
export const test = base.extend<{ lira: Lira }>({
  lira: async ({ page, baseURL }, run, info) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", (d) => d.accept());
    await page.route((u) => !u.href.startsWith(baseURL!) && u.protocol.startsWith("http"), (r) =>
      // общая библиотека (если она настроена) отвечает, что пуста, — не ждём повторов запроса
      r.request().url().includes("supabase")
        ? r.fulfill({ json: [], headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" } })
        : r.abort(),
    );
    await run(new Lira(page, info.project.name === "phone"));
    expect(errors).toEqual([]);
  },
});
export { expect };
