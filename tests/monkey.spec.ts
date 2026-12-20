import type { Page } from "@playwright/test";
import { expect, test, tone, TRACKS, type Lira } from "./lira";

// «Обезьянка»: случайные действия подряд, как у человека, который жмёт всё подряд, и после них проверка законов
// из docs/laws.md. Случайность повторяемая: по номеру-зерну те же шаги идут в том же порядке.
//   MONKEY_SEED=7,8,9 MONKEY_STEPS=80 npx playwright test tests/monkey.spec.ts --project=pc
// Упала — в отчёте зерно и все шаги, их можно повторить.

/** Повторяемые случайные числа (mulberry32) */
function dice(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, pick: <T,>(xs: T[]) => xs[Math.floor(next() * xs.length)], chance: (p: number) => next() < p };
}

/** Что должно быть по мнению человека: папка песни → её название, лайки, плейлисты */
interface Model {
  songs: Map<string, { title: string; broken?: true }>;
  liked: Set<string>;
  playlists: Map<string, Set<string>>;
}

/** Что на самом деле лежит в папке с музыкой. Попали на запись — Лира как раз пишет файл, читаем ещё раз. */
async function disk(page: Page, tries = 5): ReturnType<typeof read> {
  try {
    return await read(page);
  } catch (e) {
    if (tries <= 1 || !/JSON/.test(String(e))) throw e;
    await page.waitForTimeout(400);
    return disk(page, tries - 1);
  }
}
const read = (page: Page) =>
  page.evaluate(async () => {
    const lib = await (await navigator.storage.getDirectory()).getDirectoryHandle("library");
    const parse = (name: string, text: string) => {
      try {
        return JSON.parse(text);
      } catch {
        throw new Error(`JSON: ${name} не читается, в нём ${text.length} знаков`);
      }
    };
    const songs: Record<string, { title?: string; audio: boolean }> = {};
    let data: { liked?: string[]; playlists?: { name: string; trackIds: string[] }[] } = {};
    for await (const h of lib.values()) {
      if (h.kind === "file") {
        if (h.name === "library.json") data = parse("library.json", await (await (h as FileSystemFileHandle).getFile()).text());
        continue;
      }
      if (h.name.startsWith(".") || h.name.startsWith("lira-") || h.name === "fonts") continue;
      const entry = { title: undefined as string | undefined, audio: false };
      for await (const f of (h as FileSystemDirectoryHandle).values()) {
        if (/^audio\.|\.wav$/.test(f.name)) entry.audio = true;
        if (f.name === "track.json") entry.title = (parse(`${h.name}/track.json`, await (await (f as FileSystemFileHandle).getFile()).text()) as { title?: string }).title;
      }
      songs[h.name] = entry;
    }
    return { songs, liked: data.liked ?? [], playlists: (data.playlists ?? []).map((p) => ({ name: p.name, ids: p.trackIds })) };
  });

async function run(lira: Lira, page: Page, seed: number, steps: number) {
  const r = dice(seed);
  const log: string[] = [];
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // что Лира сама сказала про сбои: при падении это первое, что надо видеть
  const said: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "warning" || m.type() === "error") said.push(m.text().slice(0, 300));
  });
  const m: Model = { songs: new Map(), liked: new Set(), playlists: new Map() };
  let made = 0;
  const main = page.locator("#main-scroll");
  const row = (title: string) => main.getByText(title, { exact: true }).first();
  const current = async () => {
    const t = await lira.title();
    return [...m.songs].find(([, s]) => s.title === t)?.[0];
  };
  const menu = async (dir: string, ...path: string[]) => {
    await lira.open("/library/");
    await row(m.songs.get(dir)!.title).click({ button: "right" });
    for (const [i, item] of path.entries()) {
      const it = page.getByRole("menuitem", { name: item, exact: true });
      if (i < path.length - 1) await it.hover();
      else await it.click();
    }
  };
  /** Переключение песни закончилось: название на экране блокировки перестало меняться */
  const settle = async () => {
    let was = await lira.title();
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(300);
      const now = await lira.title();
      if (now === was) return;
      was = now;
    }
  };
  const live = () => [...m.songs].filter(([, s]) => !s.broken).map(([d]) => d);

  /** Законы: что человек сделал, то и лежит в папке — не больше и не меньше */
  const check = async (why: string) => {
    await page.reload();
    await expect(main, "Лира открылась").toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(1200);
    const d = await disk(page);
    const at = `${why}; зерно ${seed}`;
    // 1, 5: музыка не исчезает сама и не появляется лишней
    expect(Object.keys(d.songs).sort(), `папки песен: ${at}`).toEqual([...m.songs.keys()].sort());
    for (const [dir, s] of m.songs) {
      expect(d.songs[dir].audio, `звук «${dir}» на месте: ${at}`).toBe(true);
      // 2, 3: правка руками не пропадает
      expect(d.songs[dir].title, `название «${dir}»: ${at}`).toBe(s.title);
    }
    // 2: лайки и плейлисты не пропадают
    expect([...d.liked].sort(), `лайки: ${at}`).toEqual([...m.liked].sort());
    const lists = Object.fromEntries(d.playlists.map((p) => [p.name, [...p.ids].sort()]));
    expect(lists, `плейлисты: ${at}`).toEqual(Object.fromEntries([...m.playlists].map(([n, ids]) => [n, [...ids].sort()])));
  };

  const actions: [number, string, () => Promise<string | void>][] = [
    [
      6,
      "включить песню",
      async () => {
        const dir = r.pick([...m.songs.keys()]);
        if (!dir) return "песен нет";
        await lira.open("/library/");
        await row(m.songs.get(dir)!.title).dblclick();
        // 10: музыка не замолкает: испорченная уступает место следующей
        if (m.songs.get(dir)!.broken) {
          if (live().length) await expect.poll(current, { timeout: 15_000 }).not.toBe(dir);
        } else await expect.poll(current, { timeout: 15_000 }).toBe(dir);
        return dir;
      },
    ],
    [3, "следующая", async () => void (await page.keyboard.press("Shift+ArrowRight"), await settle())],
    [2, "предыдущая", async () => void (await page.keyboard.press("Shift+ArrowLeft"), await settle())],
    [2, "пауза или играть", async () => void (await page.keyboard.press("Space"))],
    [
      5,
      "лайк играющей",
      async () => {
        const dir = await current();
        if (!dir) return "ничего не играет";
        await page.keyboard.press("KeyL");
        if (m.liked.has(dir)) m.liked.delete(dir);
        else m.liked.add(dir);
        // сердце на экране отозвалось — значит, лайк точно поставлен; потом проверим, что он не пропал
        await expect(page.getByTitle("Нравится (L)"), `L сработала: ${dir}`).toHaveAttribute("aria-pressed", String(m.liked.has(dir)), { timeout: 5000 });
        return dir;
      },
    ],
    [
      3,
      "переименовать",
      async () => {
        const dir = r.pick(live());
        if (!dir) return "песен нет";
        const title = `Имя ${++made}`;
        await menu(dir, "О треке и редактирование");
        await page.locator('span.label:text-is("Название") + input').fill(title);
        await page.getByRole("button", { name: "Сохранить" }).click();
        await page.waitForTimeout(500);
        m.songs.get(dir)!.title = title;
        return `${dir} → ${title}`;
      },
    ],
    [
      3,
      "в плейлист",
      async () => {
        const dir = r.pick(live());
        if (!dir) return "песен нет";
        const names = [...m.playlists.keys()];
        const title = m.songs.get(dir)!.title;
        const name = names.length && r.chance(0.6) ? r.pick(names) : title;
        if (name === title && m.playlists.has(title)) return "такой плейлист уже есть";
        await menu(dir, "Добавить в плейлист", name === title ? "Новый плейлист" : name);
        await expect(page.getByText(name === title ? `Создан плейлист «${name}»` : `Добавлено в «${name}»`).first(), "Лира ответила").toBeVisible({ timeout: 5000 });
        const ids = m.playlists.get(name) ?? new Set<string>();
        m.playlists.set(name, ids.add(dir));
        return `${dir} → «${name}»`;
      },
    ],
    [
      2,
      "удалить песню",
      async () => {
        if (m.songs.size < 3) return "мало песен";
        const dir = r.pick([...m.songs.keys()]);
        await menu(dir, "Удалить из библиотеки");
        await expect(main.getByText(m.songs.get(dir)!.title, { exact: true })).toHaveCount(0, { timeout: 10_000 });
        // песня одна на устройстве: вместе с ней уходят её лайк и места в плейлистах
        m.songs.delete(dir);
        m.liked.delete(dir);
        for (const ids of m.playlists.values()) ids.delete(dir);
        return dir;
      },
    ],
    [
      2,
      "добавить песню",
      async () => {
        const n = ++made;
        const broken = ![...m.songs.values()].some((s) => s.broken) && r.chance(0.3);
        const title = broken ? `Шум ${n}` : `Песня ${n}`;
        const buffer = broken ? Buffer.from("это не звук ".repeat(300)) : tone(200 + n * 7, 6);
        await (await lira.add([{ name: `Обезьяна - ${title}.wav`, mimeType: "audio/wav", buffer }])).waitFor({ timeout: 30_000 });
        m.songs.set(title, broken ? { title, broken } : { title });
        return title;
      },
    ],
    [
      3,
      "перейти",
      async () => {
        const to = r.pick(["Моя волна", "Треки", "Мне нравится", "Плейлисты", "История", "Настройки"]);
        await page.getByRole("navigation").getByRole("link", { name: to, exact: true }).first().click();
        return to;
      },
    ],
    [
      2,
      "закрыть посередине",
      async () => {
        // 11: закрыли сразу после действия — ничего не испортилось (проверка ниже)
        await page.keyboard.press("KeyL");
        const dir = await current();
        if (dir) {
          if (m.liked.has(dir)) m.liked.delete(dir);
          else m.liked.add(dir);
        }
        await page.reload();
        return dir ?? "ничего не играло";
      },
    ],
  ];
  const total = actions.reduce((n, [w]) => n + w, 0);

  await lira.start();
  await (await lira.add(TRACKS)).waitFor();
  for (const [dir, title] of [["Сияние", "Сияние"], ["Вечер", "Вечер"], ["Снег", "Снег"]]) m.songs.set(dir, { title });

  try {
    for (let i = 1; i <= steps; i++) {
      let roll = r.next() * total;
      const [, name, act] = actions.find(([w]) => (roll -= w) < 0)!;
      const what = await act();
      log.push(`${i}. ${name}${what ? `: ${what}` : ""}`);
      await expect(main, `после шага ${i}`).toBeVisible({ timeout: 20_000 });
      // 6: молчаливых сбоев нет
      expect(errors, `ошибки страницы после шага ${i}`).toEqual([]);
      if (i % 8 === 0) await check(`после шага ${i}`);
    }
    await check("в конце");
  } catch (e) {
    await test.info().attach("шаги", { body: [`зерно ${seed}`, ...log].join("\n"), contentType: "text/plain" });
    const warned = said.length ? `\n\nЛира предупреждала:\n${said.slice(-8).join("\n")}` : "";
    throw new Error(`Зерно ${seed}, шаги:\n${log.slice(-12).join("\n")}${warned}\n\n${(e as Error).message}`);
  }
}

const seeds = process.env.MONKEY_SEED ? process.env.MONKEY_SEED.split(",").map(Number) : [1, 2, 3, 4, 9];
const steps = Number(process.env.MONKEY_STEPS) || 40;
for (const seed of seeds)
  test(`обезьянка: ${steps} случайных шагов, зерно ${seed}`, async ({ lira, page }) => {
    test.skip(lira.phone, "клавиши и правый щелчок — на компьютере");
    test.setTimeout(steps * 8000 + 60_000);
    await run(lira, page, seed, steps);
  });
