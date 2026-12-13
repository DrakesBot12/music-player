import { center, expect, test } from "./lira";

for (const [deck, where] of [
  ["vinyl", "пластинке"],
  ["cassette", "кассете"],
] as const)
  test(`наклейки на ${where}`, async ({ lira, page }) => {
    await lira.start({ deck });
    await (await lira.add()).waitFor();
    await lira.play("Сияние");
    await lira.open("/");
    await page.waitForTimeout(800);
    await page.getByTitle(`Наклейки и рисунки на ${where}`).first().click();
    const ed = page.getByRole("dialog", { name: `Наклейки на ${where}` });
    const button = (name: string) => ed.getByRole("button", { name, exact: true });
    const all = ed.locator("svg [data-item]");
    const frame = ed.locator("[class$=_frame]");
    const size = () => frame.evaluate((e) => [parseFloat(e.style.width), parseFloat(e.style.height)]);
    await page.waitForTimeout(500);
    const art = (await ed.locator("[class$=_shell] > [class$=_art]").boundingBox())!;
    const at = (x: number, y: number): [number, number] => [art.x + art.width * x, art.y + art.height * y];

    // фигура: сдвинуть, повернуть, увеличить, растянуть
    await button("Звезда").click();
    const was = await frame.getAttribute("style");
    await lira.drag(await center(frame), at(0.6, 0.55));
    expect(await frame.getAttribute("style")).not.toBe(was);
    const mid = await center(frame);
    const [w0] = await size();
    const grip = await center(ed.locator("[data-at=br]"));
    await lira.drag(grip, [mid[0] + (grip[0] - mid[0]) * 1.5, mid[1] + (grip[1] - mid[1]) * 1.5]);
    const [w1, h1] = await size();
    expect(w1).toBeGreaterThan(w0 * 1.2);
    const turn = () => frame.evaluate((e) => (parseFloat(e.style.transform.split("rotate(")[1]) * Math.PI) / 180);
    const [side, a] = [await center(ed.locator("[data-grip=right]")), await turn()];
    await lira.drag(side, [side[0] + 40 * Math.cos(a), side[1] + 40 * Math.sin(a)]);
    const [w2, h2] = await size();
    expect(w2).toBeGreaterThan(w1 + 25);
    expect(Math.abs(h2 - h1)).toBeLessThan(1);
    await lira.drag(await center(ed.locator("[data-grip=turn]")), at(0.9, 0.55));
    expect(await turn()).not.toBe(a);

    // копия, слои, удаление, отмена
    await button("Копия").click();
    await expect(all).toHaveCount(2);
    await ed.getByTitle("На слой ниже").click();
    await expect(ed.getByTitle("На слой ниже")).toBeDisabled();
    await ed.getByTitle("Удалить (Delete)").click();
    await expect(all).toHaveCount(1);
    await page.keyboard.press("Control+z");
    await expect(all).toHaveCount(2);
    await page.keyboard.press("Control+Shift+z");
    await expect(all).toHaveCount(1);

    // эмодзи, надпись, буквы
    await button("Эмодзи").click();
    await button("Эмодзи 😎").click();
    await button("Надписи").click();
    await ed.getByLabel("Надпись").fill("хит");
    await button("От руки").click();
    await ed.getByLabel("Надпись").fill("хиты");
    await expect(all).toHaveCount(3);
    await button("Новая").click();
    await ed.getByLabel("Надпись").fill("да");
    await button("Буквами").click();
    await expect(all).toHaveCount(5);

    // рисунок: два мазка — одна вещь, ластик стирает
    await button("Рисунок").click();
    await lira.drag(at(0.3, 0.75), at(0.5, 0.85));
    await lira.drag(at(0.5, 0.75), at(0.3, 0.85));
    await expect(all).toHaveCount(6);
    const ink = () => ed.locator("svg g[data-item]").last().evaluate((g) => g.innerHTML.length);
    const full = await ink();
    await button("Ластик").click();
    await lira.drag(at(0.4, 0.72), at(0.4, 0.9));
    expect(await ink()).not.toBe(full);

    // приближение
    await ed.getByTitle("Приблизить (Ctrl +)").click();
    await expect(ed.getByTitle("Показать целиком (Ctrl 0)")).toHaveText("150%");
    await ed.getByTitle("Показать целиком (Ctrl 0)").click();
    await expect(ed.getByTitle("Показать целиком (Ctrl 0)")).toHaveText("100%");

    // вышли, перезапустили — всё на месте
    const count = await all.count();
    await button("Готово").click();
    await page.waitForTimeout(900);
    await lira.open("/");
    await page.waitForTimeout(1200);
    await page.getByTitle(`Наклейки и рисунки на ${where}`).first().click();
    await expect(all).toHaveCount(count);
  });
