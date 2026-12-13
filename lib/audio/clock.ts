/** Плавные часы: браузер обновляет currentTime рывками, между ними досчитываем по performance.now(). */
export class SmoothClock {
  private raw = 0;
  private base = 0;
  private perf = 0;

  reset(t: number) {
    this.raw = t;
    this.base = t;
    this.perf = performance.now();
  }

  time(el: HTMLAudioElement): number {
    const now = performance.now();
    const ct = el.currentTime;
    if (el.paused) {
      this.reset(ct);
      return ct;
    }
    if (ct !== this.raw) {
      // браузер обновил время — подтягиваемся, не прыгая назад на мелочи
      const predicted = this.base + ((now - this.perf) / 1000) * el.playbackRate;
      this.raw = ct;
      this.base = Math.abs(predicted - ct) < 0.08 ? Math.max(ct, predicted) : ct;
      this.perf = now;
      return this.base;
    }
    const est = this.base + ((now - this.perf) / 1000) * el.playbackRate;
    return Math.min(est, ct + 0.35);
  }
}
