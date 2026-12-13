// Звуковая цепочка: два <audio> → эквалайзер → обработка → громкость → анализатор.
import { EQ_FREQS } from "../defaults";
import type { SoundFx } from "../types";
import { buildFx, type FxChain } from "./fx";

export class SoundGraph {
  ctx: AudioContext | null = null;
  /** Своя громкость у каждого <audio> — для кроссфейда */
  private gains: GainNode[] = [];
  private eq: BiquadFilterNode[] = [];
  private master: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private freqBuf: Uint8Array<ArrayBuffer> | null = null;
  /** Отдельный анализатор без сглаживания — для поиска долей (сглаженный их размывает) */
  private onsetAnalyser: AnalyserNode | null = null;
  private onsetBuf: Uint8Array<ArrayBuffer> | null = null;
  private eqGains = new Array(10).fill(0);
  private eqEnabled = false;
  private fx: SoundFx = "off";
  private fxLevel = 0;
  private chain: FxChain | null = null;
  private chainFx: SoundFx = "off";

  /** AudioContext создаём только после жеста пользователя. */
  open(els: HTMLAudioElement[], active: number, volume: number) {
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
      return;
    }
    try {
      const ctx = new AudioContext({ latencyHint: "playback" });
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.eq = EQ_FREQS.map((f, i) => {
        const b = ctx.createBiquadFilter();
        b.type = i === 0 ? "lowshelf" : i === EQ_FREQS.length - 1 ? "highshelf" : "peaking";
        b.frequency.value = f;
        b.Q.value = 1.1;
        return b;
      });
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0.8;
      for (let i = 0; i < this.eq.length - 1; i++) this.eq[i].connect(this.eq[i + 1]);
      this.applyFx(0);
      this.master.connect(this.analyser);
      this.onsetAnalyser = ctx.createAnalyser();
      this.onsetAnalyser.fftSize = 1024;
      this.onsetAnalyser.smoothingTimeConstant = 0.15;
      this.master.connect(this.onsetAnalyser);
      this.analyser.connect(ctx.destination);
      this.gains = els.map((el, i) => {
        const src = ctx.createMediaElementSource(el);
        const g = ctx.createGain();
        g.gain.value = i === active ? 1 : 0;
        src.connect(g);
        g.connect(this.eq[0]);
        return g;
      });
      els.forEach((el) => (el.volume = 1));
      // Сразу ставим нужные значения, без плавного подхода: иначе первые миллисекунды идут на 100% — слышен стук.
      this.eq.forEach((b, i) => (b.gain.value = this.eqEnabled ? this.eqGains[i] ?? 0 : 0));
      this.master.gain.value = volume;
    } catch (e) {
      console.warn("Web Audio недоступен, играем без эквалайзера", e);
    }
  }

  get canFade() {
    return !!this.ctx && this.gains.length === 2;
  }

  /** Старт с тишины и короткое нарастание — без щелчка, даже если начинаем с середины трека. */
  rise(volume: number) {
    if (!this.master || !this.ctx) return;
    const g = this.master.gain;
    const now = this.ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(0, now);
    g.linearRampToValueAtTime(volume, now + 0.08);
  }

  /** Громкость; false — цепочки ещё нет, её ставят самим <audio> */
  setVolume(volume: number) {
    if (!this.master || !this.ctx) return false;
    this.master.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.02);
    return true;
  }

  /** Слышен только один <audio> */
  solo(active: number) {
    if (!this.ctx || !this.canFade) return;
    const now = this.ctx.currentTime;
    this.gains.forEach((g, i) => {
      g.gain.cancelScheduledValues(now);
      g.gain.setValueAtTime(i === active ? 1 : 0, now);
    });
  }

  /** Один <audio> проступает, другой затихает */
  cross(from: number, to: number, seconds: number) {
    const now = this.ctx!.currentTime;
    const [was, next] = [this.gains[from].gain, this.gains[to].gain];
    next.cancelScheduledValues(now);
    next.setValueAtTime(0, now);
    next.linearRampToValueAtTime(1, now + seconds);
    was.cancelScheduledValues(now);
    was.setValueAtTime(was.value, now);
    was.linearRampToValueAtTime(0, now + seconds);
  }

  setEq(gains: number[], enabled: boolean) {
    this.eqGains = gains;
    this.eqEnabled = enabled;
    this.applyEq();
  }
  private applyEq() {
    if (!this.ctx) return;
    this.eq.forEach((b, i) => b.gain.setTargetAtTime(this.eqEnabled ? this.eqGains[i] ?? 0 : 0, this.ctx!.currentTime, 0.03));
  }

  /** Обработка звука: сменили эффект — старый гаснет, новый проступает; сменили силу — едут ручки внутри */
  setFx(fx: SoundFx, level: number) {
    if (fx === this.fx && level === this.fxLevel) return;
    this.fx = fx;
    this.fxLevel = level;
    if (this.ctx) this.applyFx(0.25);
  }
  private applyFx(fade: number) {
    const ctx = this.ctx!;
    if (this.chain && this.chainFx === this.fx) {
      this.chain.set(this.fxLevel, 0.04);
      return;
    }
    const was = this.chain;
    const now = ctx.currentTime;
    const next = buildFx(ctx, this.fx);
    next.set(this.fxLevel, 0);
    next.output.gain.setValueAtTime(fade ? 0 : 1, now);
    if (fade) next.output.gain.linearRampToValueAtTime(1, now + fade);
    this.eq[this.eq.length - 1].connect(next.input);
    next.output.connect(this.master!);
    this.chain = next;
    this.chainFx = this.fx;
    if (!was) return;
    was.output.gain.cancelScheduledValues(now);
    was.output.gain.setValueAtTime(was.output.gain.value, now);
    was.output.gain.linearRampToValueAtTime(0, now + fade);
    window.setTimeout(() => {
      this.eq[this.eq.length - 1].disconnect(was.input);
      was.stop();
    }, fade * 1000 + 80);
  }

  /** Спектр без сглаживания (0–255 по корзинам) и ширина корзины в Гц — для детектора долей. */
  spectrum(): { data: Uint8Array; binHz: number } | null {
    const a = this.onsetAnalyser;
    if (!a || !this.ctx) return null;
    if (!this.onsetBuf || this.onsetBuf.length !== a.frequencyBinCount) this.onsetBuf = new Uint8Array(a.frequencyBinCount);
    a.getByteFrequencyData(this.onsetBuf);
    return { data: this.onsetBuf, binHz: this.ctx.sampleRate / a.fftSize };
  }

  /** Энергия диапазона частот 0–1 (для визуализатора и пульса). */
  energy(fromHz: number, toHz: number): number {
    const a = this.analyser;
    if (!a || !this.ctx) return 0;
    if (!this.freqBuf || this.freqBuf.length !== a.frequencyBinCount) this.freqBuf = new Uint8Array(a.frequencyBinCount);
    a.getByteFrequencyData(this.freqBuf);
    const binHz = this.ctx.sampleRate / a.fftSize;
    const lo = Math.max(0, Math.floor(fromHz / binHz));
    const hi = Math.min(this.freqBuf.length - 1, Math.ceil(toHz / binHz));
    let sum = 0;
    for (let i = lo; i <= hi; i++) sum += this.freqBuf[i];
    return sum / ((hi - lo + 1) * 255);
  }
}
