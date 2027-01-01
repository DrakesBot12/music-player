import { center, expect, test } from "./lira";

const line = "[class*=_lyrics] [class*=_line][class*=_active]";

test.beforeEach(async ({ lira }) => {
  await lira.start();
  await (await lira.add()).waitFor();
  await lira.play("Сияние");
  await lira.full();
});

test("повтор и перемешивание переключаются без всплывающих уведомлений", async ({ lira, page }) => {
  const status = page.getByRole("status");
  await status.getByRole("button", { name: "Закрыть уведомление" }).evaluateAll((buttons) => buttons.forEach((button) => (button as HTMLButtonElement).click()));
  const initialToasts = await status.locator(":scope > div").count();
  const controls = lira.phone ? page : page.getByRole("dialog", { name: "Плеер на весь экран" });
  const repeat = lira.phone ? controls.getByRole("button", { name: "Повтор" }) : controls.getByTitle("Повтор");
  const shuffle = lira.phone ? controls.getByRole("button", { name: "Перемешать" }) : controls.getByTitle("Перемешать");
  const active = (button: typeof repeat) => button.evaluate((el) => el.className.includes("ccOn") || el.className.split(/\s+/).includes("on"));

  await repeat.click();
  expect(await active(repeat)).toBe(true);
  await repeat.click();
  await repeat.click();
  expect(await active(repeat)).toBe(false);
  await shuffle.click();
  expect(await active(shuffle)).toBe(true);
  await shuffle.click();
  expect(await active(shuffle)).toBe(false);
  await expect(status.locator(":scope > div")).toHaveCount(initialToasts);
});

test("текст идёт за музыкой, а нажатие перематывает", async ({ lira, page }) => {
  await lira.seek(7.3);
  if (lira.phone) {
    // у обложки строк нет, вместо них — откуда играет; текст открывает кнопка
    await expect(page.getByText("Третья строка")).toHaveCount(0);
    await expect(page.locator("[class*=_from]")).toHaveText("Все треки");
    await page.getByRole("button", { name: "Текст", exact: true }).click();
  }
  await expect(page.locator(line)).toHaveText("Третья строка");
  await page.getByText("Четвёртая строка").last().click();
  await expect(page.locator(line)).toHaveText("Четвёртая строка");
});

test("звук: «Nightcore», «Обычный» и сброс", async ({ lira, page }) => {
  await lira.panel("Звук");
  await expect(lira.reset).toBeDisabled();
  const plain = page.getByRole("button", { name: /Обычный/ });
  const night = page.getByRole("button", { name: /Nightcore/ });
  await night.click();
  await expect(plain).toHaveAttribute("aria-pressed", "false");
  await plain.click();
  await expect(plain).toHaveAttribute("aria-pressed", "true");
  await night.click();
  await lira.reset.click();
  await expect(plain).toHaveAttribute("aria-pressed", "true");
  await expect(lira.reset).toBeDisabled();
});

test("оформление: стиль, brat и сброс", async ({ lira, page }) => {
  await lira.panel(/^Оформление/);
  await page.getByRole("button", { name: "Неон", exact: true }).click();
  await expect(lira.reset).toBeEnabled();
  await page.getByRole("button", { name: "Расширенный" }).click();
  await page.waitForTimeout(300);
  await page.getByRole("button", { name: "Обычный", exact: true }).click();
  await page.getByRole("button", { name: "brat", exact: true }).click();
  await expect(page.locator("[class*=_bratMode]")).toHaveCount(1);
  await lira.reset.click();
  await expect(page.locator("[class*=_bratMode]")).toHaveCount(0);
  await expect(lira.reset).toBeDisabled();
});

test("синхронизация: тап, отмена, сдвиг и сохранение", async ({ lira, page }) => {
  await lira.panel(/^Синхронизация/);
  const times = page.locator("[class*=_timeInput]");
  await expect(times).toHaveCount(5);
  const before = await times.first().inputValue();
  await page.keyboard.press("Enter"); // пауза
  await lira.seek(2.5);
  await page.locator("[class*=_syncRow]").first().locator("[class*=_syncNum]").click();
  await page.getByRole("button", { name: "Тап", exact: true }).click();
  await expect(times.first()).not.toHaveValue(before);
  const tapped = await times.first().inputValue();
  await page.getByTitle("Отменить (Ctrl+Z)").last().click();
  await expect(times.first()).toHaveValue(before);
  await page.getByTitle("Повторить (Ctrl+Y)").click();
  await expect(times.first()).toHaveValue(tapped);
  await times.nth(1).fill("0:05,5");
  await times.nth(1).blur();
  await page.getByTitle("Позже на 0.1 с").nth(1).click();
  await expect(times.nth(1)).toHaveValue("00:05.60");
  await page.getByTitle("Вставить строку ниже (пустая = проигрыш)").last().click();
  await expect(times).toHaveCount(6);
  await page.getByTitle("Удалить строку").last().click();
  await expect(times).toHaveCount(5);
  await page.getByLabel("Сдвиг всего текста, секунды").fill("1");
  await page.getByRole("button", { name: "Вшить" }).click();
  await expect(times.nth(1)).toHaveValue("00:06.60");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByText("Сохранено в lyrics.lrc")).toBeVisible();
  await lira.closePanel();
  await lira.panel(/^Синхронизация/);
  await expect(times.nth(1)).toHaveValue("00:06.60");
});

test("телефон: свайп обложки и плашки, прокрутка вниз, меню-шторка", async ({ lira, page }) => {
  test.skip(!lira.phone, "только телефон");
  const cdp = await page.context().newCDPSession(page);
  const swipe = async (from: [number, number], to: [number, number]) => {
    const at = (k: number) => [{ x: from[0] + (to[0] - from[0]) * k, y: from[1] + (to[1] - from[1]) * k }];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) });
    for (let i = 1; i <= 8; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(i / 8) });
      await page.waitForTimeout(16);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(900);
  };
  const shot = async (sel: string) => center(page.locator(sel).first());
  const side = (p: [number, number], dx: number): [[number, number], [number, number]] => [[p[0] - dx / 2, p[1]], [p[0] + dx / 2, p[1]]];
  const now = () => lira.title();
  const first = await now();

  // мимо обложки — ничего, по обложке — следующий и назад
  const cover = await shot("[data-at=now] [class*=_coverCard]");
  await swipe(...side([cover[0], cover[1] + 225], -200)); // название под обложкой
  expect(await now()).toBe(first);
  await swipe(...side(await shot("[data-at=now] [class*=_coverCard]"), -200));
  await expect.poll(now).not.toBe(first);
  await swipe(...side(await shot("[data-at=now] [class*=_coverCard]"), 200));
  await expect.poll(now).toBe(first);

  // вниз — исполнитель (свайп по обложке прокрутку не ломает)
  const about = page.getByRole("heading", { name: "Исполнитель" });
  await swipe([190, 700], [190, 250]);
  await expect(about).toBeInViewport();
  await swipe([190, 250], [190, 750]);

  // вниз за обложку — плеер закрывается, чуть-чуть — остаётся
  const full = page.getByRole("dialog", { name: "Плеер на весь экран" });
  const art = await shot("[data-at=now] [class*=_coverCard]");
  await page.waitForTimeout(500);
  await swipe(art, [art[0], art[1] + 50]);
  await expect(full).toBeVisible();
  await swipe(art, [art[0], art[1] + 260]);
  await expect(full).toBeHidden();
  await lira.full();

  // меню: тянем за верх вниз — закрывается
  await page.getByRole("button", { name: "Настроить", exact: true }).click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await page.waitForTimeout(500);
  const head = await shot("[class*=_sheetHead]");
  await swipe(head, [head[0], head[1] + 220]);
  await expect(menu).toHaveCount(0);

  // режим текста: свайп по плашке
  await page.getByRole("button", { name: "Текст", exact: true }).click();
  await swipe(...side(await shot("[data-at=now] [class*=_mobileBackMain]"), -180));
  await expect.poll(now).not.toBe(first);

  // на главной свой плеер: нижний появляется, только когда тот пролистали
  await lira.open("/");
  const mini = page.getByRole("region", { name: "Плеер", includeHidden: true });
  await expect(mini).toBeHidden();
  await page.locator("#main-scroll").evaluate((e) => e.scrollTo(0, 2000));
  await expect(mini).toBeVisible();
  await lira.open("/library/");
  await expect(mini).toBeVisible();
  // нижняя плашка: листается, отрывается от меню и прирастает обратно без следа
  const before = await now();
  await swipe(...side(await shot("[data-at=now] [class*=_miniCard]"), -200));
  await expect.poll(now).not.toBe(before);
  await expect(page.locator("[data-drop]")).toHaveCount(0);
  // плашка стоит там, куда её довёл палец, и сама не уезжает; играет прежний трек; увели обратно — ничего не сменилось
  const held = await now();
  const [mx, my] = await shot("[data-at=now] [class*=_miniCard]");
  const drag = async (type: string, from: number, to: number) => {
    for (let i = 1; i <= 12; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: i === 1 && type ? "touchStart" : "touchMove", touchPoints: [{ x: from + ((to - from) * i) / 12, y: my }] });
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(900);
  };
  const shown = () => page.locator("[class*=_miniCard]").evaluateAll((all) => all.find((e) => Math.abs(e.getBoundingClientRect().left - 8) < 2)?.querySelector("[class*=_miniTitle]")?.textContent);
  const left = () => page.locator("[data-at=now] [class*=_miniCard]").first().evaluate((e) => e.getBoundingClientRect().left);
  await drag("start", mx + 130, mx - 40);
  const half = await left();
  expect(half).toBeLessThan(-150);
  expect(half).toBeGreaterThan(-320);
  await page.waitForTimeout(400);
  expect(await left()).toBe(half);
  await drag("", mx - 40, mx - 145);
  expect(await shown()).not.toBe(held);
  expect(await now()).toBe(held);
  // назад от соседней плашки — тоже капля
  await expect(page.locator("[data-drop]")).toHaveCount(0);
  await drag("", mx - 145, mx - 40);
  await expect(page.locator("#dock-plate[data-drop]")).toHaveCount(1);
  await drag("", mx - 40, mx + 130 - 170 / 12); // туда, где палец коснулся
  expect(await shown()).toBe(held);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(600);
  expect(await now()).toBe(held);
  // довели и отпустили — переключился
  await drag("start", mx + 110, mx - 70);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(now).not.toBe(held);
  await expect(page.locator("[data-drop]")).toHaveCount(0);
  // кнопка текста в нижнем плеере открывает сразу весь текст
  await lira.play("Сияние");
  await mini.getByRole("button", { name: "Открыть текст" }).click();
  await expect(page.locator("[data-at=now] [class*=_mobileBackMain]")).toBeVisible();
  // стрелка в плашке возвращает к обложке
  await page.waitForTimeout(600);
  await page.getByRole("button", { name: "Закрыть текст" }).click();
  await expect(page.locator("[data-at=now] [class*=_coverCard]")).toBeVisible();
});

test("таймер сна: по времени и до конца трека", async ({ lira, page }) => {
  const label = /^Таймер сна/;
  const open = async () => {
    if (lira.phone) await page.getByRole("dialog", { name: "Плеер на весь экран" }).getByRole("button", { name: "Ещё", exact: true }).click();
    else await page.getByRole("region", { name: "Плеер" }).getByTitle("Ещё").click();
    await page.getByText(label).first().click();
  };
  const box = page.getByRole("dialog", { name: "Таймер сна" });
  const sounds = () => page.evaluate(() => (window as unknown as { __audio: HTMLAudioElement[] }).__audio.some((a) => !a.paused && !a.ended));
  if (!lira.phone) {
    await page.keyboard.press("Escape");
    await lira.open("/library/");
  }
  await lira.play("Сияние");
  if (lira.phone) await lira.full();
  await expect.poll(sounds).toBe(true);

  // по времени: минута, часы уводим вперёд
  await open();
  const dial = box.getByRole("slider");
  await dial.press("PageDown");
  await expect(box.getByText("25:00")).toBeVisible();
  for (let i = 0; i < 5; i++) await dial.press("PageDown");
  await expect(box.getByText("1:00", { exact: true })).toBeVisible();
  await box.getByRole("button", { name: "Запустить" }).click();
  await expect(box).toBeHidden();
  await open();
  await expect(box.getByText(/^00:5\d$/)).toBeVisible();
  await box.getByRole("button", { name: "Закрыть" }).click();
  expect(await sounds()).toBe(true);
  await page.evaluate(() => {
    const now = Date.now;
    Date.now = () => now() + 60_000;
  });
  await expect.poll(sounds).toBe(false);

  // до конца трека: доиграл — следующий сам не включается
  await lira.play("Сияние");
  await expect.poll(sounds).toBe(true);
  const title = await lira.title();
  if (lira.phone) await lira.full();
  await open();
  await box.getByRole("button", { name: "До конца трека" }).click();
  await box.getByRole("button", { name: "Запустить" }).click();
  await page.evaluate(() => (window as unknown as { __audio: HTMLAudioElement[] }).__audio.filter((a) => !a.paused).forEach((a) => (a.currentTime = a.duration - 0.5)));
  await expect.poll(sounds).toBe(false);
  await page.waitForTimeout(1500);
  expect(await sounds()).toBe(false);
  expect(await lira.title()).toBe(title);
});

test("«назад» на телефоне закрывает то, что сверху", async ({ lira, page }) => {
  test.skip(!lira.phone, "только телефон");
  const back = () => page.evaluate(() => (window as unknown as { __liraBack(): boolean }).__liraBack());
  const full = page.getByRole("dialog", { name: "Плеер на весь экран" });
  const menu = page.getByRole("menu");
  const more = full.getByRole("button", { name: "Ещё", exact: true });
  await more.click();
  await page.waitForTimeout(400);
  expect(await back()).toBe(true);
  await expect(menu).toHaveCount(0);
  await expect(full).toBeVisible();
  // Esc тоже закрывает только меню
  await more.click();
  await page.waitForTimeout(400);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await page.waitForTimeout(400);
  await expect(full).toBeVisible();
  await more.click();
  await page.getByText(/^Таймер сна/).first().click();
  await expect(page.getByRole("dialog", { name: "Таймер сна" })).toBeVisible();
  await back();
  await expect(page.getByRole("dialog", { name: "Таймер сна" })).toHaveCount(0);
  await page.getByRole("button", { name: "Текст", exact: true }).click();
  await expect(page.getByRole("button", { name: "Закрыть текст" }).first()).toBeVisible();
  await page.waitForTimeout(500);
  await back(); // текст → обложка
  await expect(page.getByRole("button", { name: "Текст", exact: true })).toBeVisible();
  await back();
  await expect(full).toBeHidden();
  expect(await back()).toBe(false);
});
