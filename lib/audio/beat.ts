// Детектор долей для «пульса в бит» и смены цветов в brat-теме red.
// Раньше смотрели только на бас — мелодия без бочки не качала. Теперь spectral flux:
// по нескольким полосам (бас, середина, верх) считаем, насколько звук резко прибавил,
// и сравниваем с порогом, который подстраивается под сам трек.
type Source = {
  energy(fromHz: number, toHz: number): number;
  spectrum(): { data: Uint8Array; binHz: number } | null;
};

/** [от, до Гц, вес] — середина (голос, синты, гитары) весит больше: в ней мелодия */
const BANDS: [number, number, number][] = [
  [30, 150, 1],
  [150, 400, 0.9],
  [400, 1500, 1.3],
  [1500, 4000, 1.2],
  [4000, 10000, 0.7],
];
const HISTORY = 40; // ≈ 0.7 с при 60 к/с

export class BeatDetector {
  private prev: number[] = BANDS.map(() => 0);
  private hist: number[] = [];
  private pulse = 0;
  private last = 0;
  /** Сработала ли доля в последнем update() */
  hit = false;

  update(src: Source): number {
    const now = performance.now();
    this.hit = false;
    const sp = src.spectrum();
    let flux = 0;
    if (sp) {
      const { data, binHz } = sp;
      BANDS.forEach(([from, to, w], b) => {
        const lo = Math.max(0, Math.floor(from / binHz));
        const hi = Math.min(data.length - 1, Math.ceil(to / binHz));
        let sum = 0;
        for (let i = lo; i <= hi; i++) sum += data[i];
        const e = sum / ((hi - lo + 1) * 255);
        flux += w * Math.max(0, e - this.prev[b]);
        this.prev[b] = e;
      });
    } else {
      const e = src.energy(30, 4000);
      flux = Math.max(0, e - this.prev[0]);
      this.prev[0] = e;
    }

    const h = this.hist;
    const mean = h.length ? h.reduce((a, b) => a + b, 0) / h.length : 0;
    const sd = h.length ? Math.sqrt(h.reduce((a, b) => a + (b - mean) ** 2, 0) / h.length) : 0;
    const threshold = Math.max(0.02, mean + 1.6 * sd);
    h.push(flux);
    if (h.length > HISTORY) h.shift();

    if (h.length > 8 && flux > threshold && now - this.last > 180) {
      // сильная доля качает сильнее, слабая — чуть-чуть
      this.pulse = Math.max(this.pulse, Math.min(1, 0.45 + (flux / threshold - 1) * 0.6));
      this.last = now;
      this.hit = true;
    }
    this.pulse *= 0.88;
    return this.pulse;
  }
}
