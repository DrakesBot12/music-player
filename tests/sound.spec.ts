import type { Page } from "@playwright/test";
import { expect, test } from "./lira";

// Звук меряем числами на самом выходе: громкость (RMS) и высоту самого громкого тона.
type Tap = { a: AnalyserNode; ctx: BaseAudioContext };

test.beforeEach(async ({ lira, page }) => {
  test.skip(lira.phone, "звук одинаковый, хватит одного размера");
  await page.addInitScript(() => {
    const taps: Tap[] = [];
    const plain = AudioNode.prototype.connect as (...x: unknown[]) => unknown;
    AudioNode.prototype.connect = function (this: AudioNode, to: unknown, ...rest: unknown[]) {
      if (to instanceof AudioDestinationNode) {
        const a = this.context.createAnalyser();
        a.fftSize = 8192;
        a.smoothingTimeConstant = 0;
        plain.call(this, a);
        taps.push({ a, ctx: this.context });
      }
      return plain.call(this, to, ...rest);
    } as typeof AudioNode.prototype.connect;
    Object.assign(window, { __taps: taps });
  });
});

/** Громкость, высота и сколько слышно каждого из двух тонов */
const hear = (page: Page) =>
  page.evaluate(() => {
    const { a, ctx } = (window as unknown as { __taps: Tap[] }).__taps[0];
    const wave = new Float32Array(a.fftSize);
    a.getFloatTimeDomainData(wave);
    const bins = new Float32Array(a.frequencyBinCount);
    a.getFloatFrequencyData(bins);
    const hz = ctx.sampleRate / a.fftSize;
    const at = (f: number) => Math.round(Math.max(-120, ...bins.slice(Math.floor(f / hz) - 2, Math.ceil(f / hz) + 3)));
    return {
      rms: +Math.sqrt(wave.reduce((s, v) => s + v * v, 0) / wave.length).toFixed(4),
      hz: Math.round(bins.indexOf(Math.max(...bins)) * hz),
      one: at(220),
      two: at(330),
    };
  });

test("громкость, пауза, «без звука», скорость и обработка слышны на выходе", async ({ lira, page }) => {
  await lira.start();
  await (await lira.add()).waitFor();
  await lira.play("Сияние");
  const log: Record<string, object> = {};
  const now = async (name: string, wait = 700) => {
    await page.waitForTimeout(wait);
    return (log[name] = await hear(page)) as Awaited<ReturnType<typeof hear>>;
  };
  // тон 0,129 × громкость 0,8²
  const base = await now("обычный");
  expect(base.rms).toBeCloseTo(0.083, 2);
  expect(Math.abs(base.hz - 220)).toBeLessThan(8);

  await page.keyboard.press("KeyM");
  expect((await now("без звука")).rms).toBeLessThan(0.001);
  await page.keyboard.press("KeyM");
  expect((await now("снова звук")).rms).toBeCloseTo(base.rms, 2);
  await page.keyboard.press("ArrowDown");
  expect((await now("тише")).rms).toBeLessThan(base.rms - 0.005);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Space");
  expect((await now("пауза")).rms).toBeLessThan(0.001);
  await page.keyboard.press("Space");
  expect((await now("дальше")).rms).toBeCloseTo(base.rms, 2);

  await lira.full();
  await lira.panel("Звук");
  for (const name of ["Из соседней комнаты", "В машине", "На стадионе", "Под водой", "Старое радио", "Телефон", "Реверберация"]) {
    await lira.seek(2);
    await page.getByRole("button", { name }).first().click();
    expect((await now(name, 1500)).rms).toBeGreaterThan(0.005);
  }
  await page.getByRole("button", { name: /Обычный/ }).click();
  expect((await now("снова обычный", 1500)).rms).toBeCloseTo(base.rms, 2);
  await lira.seek(2);
  await page.getByRole("button", { name: /Nightcore/ }).click();
  expect(Math.abs((await now("nightcore", 1200)).hz - 275)).toBeLessThan(8);
  if (process.env.LIRA_LOG) console.log(JSON.stringify(log, null, 1));
});

test("кроссфейд: первый трек затихает, второй нарастает", async ({ lira, page }) => {
  await lira.start();
  await (await lira.add()).waitFor();
  await lira.open("/settings/");
  await page.locator("#sound input[type=range]").first().fill("4");
  await page.waitForTimeout(900);
  await lira.play("Вечер"); // 330 Гц, следующий — «Сияние» или «Снег»
  await page.waitForTimeout(500);
  await lira.seek(18.5);
  const log = [];
  for (let i = 0; i < 16; i++) {
    log.push(await hear(page));
    await page.waitForTimeout(500);
  }
  if (process.env.LIRA_LOG) console.log(log.map((x) => `${x.rms}/${x.hz}`).join("  "));
  expect(Math.abs(log[0].hz - 330)).toBeLessThan(8);
  expect(Math.abs(log[15].hz - 330)).toBeGreaterThan(50);
  expect(log[15].rms).toBeCloseTo(log[0].rms, 2);
  // прежний тон уходит совсем, а тишины между треками нет
  expect(log[15].two).toBeLessThan(log[0].two - 40);
  expect(Math.min(...log.map((x) => x.rms))).toBeGreaterThan(0.03);
});
