// Аудиодвижок: два <audio> (для кроссфейда) → эквалайзер → обработка → громкость → анализатор.
// time() — плавные часы для текста: между обновлениями currentTime досчитываем по performance.now().
import { EQ_FREQS } from "../defaults";
import type { SoundFx } from "../types";
import { buildFx, type FxChain } from "./fx";

/** status — что-то поменялось в состоянии <audio> (играет / пауза / догружается) */
type EngineEvent = "ended" | "duration" | "error" | "status" | "blocked";

const STATUS_EVENTS = ["play", "pause", "playing", "waiting", "stalled", "canplay", "canplaythrough", "loadstart", "loadeddata", "seeking", "seeked", "emptied", "ended", "error"];

/** Положение ползунка → громкость звука. Квадрат — ближе к восприятию; так же должно звучать всё, что играет мимо движка. */
export const loudness = (volume: number, muted: boolean) => (muted ? 0 : volume * volume);

class AudioEngine {
  private els: HTMLAudioElement[] = [];
  private gains: GainNode[] = [];
  private eq: BiquadFilterNode[] = [];
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  /** Отдельный анализатор без сглаживания — для поиска долей (сглаженный их размывает) */
  private onsetAnalyser: AnalyserNode | null = null;
  private onsetBuf: Uint8Array<ArrayBuffer> | null = null;
  private active = 0;
  private listeners = new Map<EngineEvent, Set<() => void>>();
  private volume = 0.8;
  private muted = false;
  /** Пластинку держат рукой: трек идёт дальше, но молча — слышен скретч */
  private hushed = false;
  private eqGains = new Array(10).fill(0);
  private eqEnabled = false;
  private fx: SoundFx = "off";
  private fxLevel = 0;
  private chain: FxChain | null = null;
  private chainFx: SoundFx = "off";
  private fading = false;
  private fadeTimer: number | null = null;
  // плавные часы
  private rawT = 0;
  private baseT = 0;
  private basePerf = 0;
  private freqBuf: Uint8Array<ArrayBuffer> | null = null;
  // скорость воспроизведения
  private rate = 1;
  private keepPitch = false;
  /** play() вызван, но браузер ещё не начал играть */
  private wantPlay = false;
  /** Адрес следующего трека, который уже грузится во втором <audio> */
  private preloaded: string | null = null;

  private ensureEls() {
    if (this.els.length || typeof window === "undefined") return;
    for (let i = 0; i < 2; i++) {
      const el = new Audio();
      el.preload = "auto";
      el.crossOrigin = "anonymous";
      el.addEventListener("ended", () => i === this.active && !this.fading && this.emit("ended"));
      el.addEventListener("durationchange", () => i === this.active && this.emit("duration"));
      el.addEventListener("error", () => i === this.active && this.emit("error"));
      for (const ev of STATUS_EVENTS) el.addEventListener(ev, () => i === this.active && this.emit("status"));
      this.els.push(el);
      this.applyRate(el);
    }
    this.applyVolume();
  }

  /** AudioContext создаём только после жеста пользователя. */
  private ensureGraph() {
    this.ensureEls();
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
      this.gains = this.els.map((el, i) => {
        const src = ctx.createMediaElementSource(el);
        const g = ctx.createGain();
        g.gain.value = i === this.active ? 1 : 0;
        src.connect(g);
        g.connect(this.eq[0]);
        return g;
      });
      this.els.forEach((el) => (el.volume = 1));
      // Сразу ставим нужные значения, без плавного подхода: иначе первые миллисекунды идут на 100% — слышен стук.
      this.eq.forEach((b, i) => (b.gain.value = this.eqEnabled ? this.eqGains[i] ?? 0 : 0));
      this.master.gain.value = this.targetVolume();
    } catch (e) {
      console.warn("Web Audio недоступен, играем без эквалайзера", e);
    }
  }

  on(ev: EngineEvent, fn: () => void) {
    if (!this.listeners.has(ev)) this.listeners.set(ev, new Set());
    this.listeners.get(ev)!.add(fn);
    return () => this.listeners.get(ev)!.delete(fn);
  }
  private emit(ev: EngineEvent) {
    this.listeners.get(ev)?.forEach((fn) => fn());
  }

  get el(): HTMLAudioElement | null {
    this.ensureEls();
    return this.els[this.active] ?? null;
  }

  /**
   * Заранее начать грузить следующий трек во втором (свободном) <audio>.
   * Когда до него дойдёт очередь, элементы просто меняются местами — звук идёт сразу.
   */
  preload(url: string) {
    this.ensureEls();
    if (this.fading || this.els.length < 2) return;
    const idle = this.els[1 - this.active];
    if (this.preloaded === url && idle.getAttribute("src") === url && !idle.error) return;
    idle.pause();
    idle.preload = "auto";
    idle.src = url;
    this.applyRate(idle);
    this.preloaded = url;
  }

  /** Этот файл уже грузится во втором <audio>? */
  hasPreload(url: string) {
    return this.preloaded === url;
  }

  /** Убрать предзагрузку (следующий трек поменялся или её больше не надо). */
  dropPreload() {
    if (!this.preloaded || this.fading) return;
    const idle = this.els[1 - this.active];
    if (idle) {
      idle.removeAttribute("src");
      idle.load();
    }
    this.preloaded = null;
  }

  load(url: string, startAt = 0) {
    this.cancelFade();
    const idle = this.els[1 - this.active];
    if (this.preloaded === url && idle?.getAttribute("src") === url && !idle.error) {
      // Следующий трек уже грузится — меняем элементы местами вместо новой загрузки.
      const old = this.els[this.active];
      this.active = 1 - this.active;
      this.preloaded = null;
      old.pause();
      old.removeAttribute("src");
      old.load();
      if (this.ctx && this.gains.length === 2) {
        const now = this.ctx.currentTime;
        this.gains.forEach((g, i) => {
          g.gain.cancelScheduledValues(now);
          g.gain.setValueAtTime(i === this.active ? 1 : 0, now);
        });
      }
      idle.currentTime = startAt;
      this.applyRate(idle);
      this.resetClock(startAt);
      this.emit("duration");
      this.emit("status");
      return;
    }
    // второй элемент мог грузить другой трек — он больше не нужен
    this.dropPreload();
    const el = this.el;
    if (!el) return;
    el.src = url;
    this.applyRate(el);
    el.currentTime = startAt;
    this.resetClock(startAt);
  }

  async play() {
    this.ensureGraph();
    const el = this.el;
    if (!el || !el.src) return;
    this.wantPlay = true;
    this.emit("status");
    // Старт с тишины и короткое нарастание — без щелчка, даже если начинаем с середины трека.
    if (el.paused && this.master && this.ctx) {
      const g = this.master.gain;
      const now = this.ctx.currentTime;
      g.cancelScheduledValues(now);
      g.setValueAtTime(0, now);
      g.linearRampToValueAtTime(this.targetVolume(), now + 0.08);
    }
    try {
      await el.play();
    } catch (e) {
      const name = (e as DOMException).name;
      if (name === "NotAllowedError") this.emit("blocked");
      else if (name !== "AbortError") console.warn(e);
    } finally {
      if (el === this.el) this.wantPlay = false;
      this.emit("status");
    }
    this.resetClock(el.currentTime);
  }

  /** Остановить и выгрузить звук совсем (смена библиотеки). */
  stop() {
    this.cancelFade();
    this.dropPreload();
    this.wantPlay = false;
    const el = this.el;
    if (el) {
      el.pause();
      el.removeAttribute("src");
      el.load();
    }
    this.emit("status");
  }

  pause() {
    this.wantPlay = false;
    // Пауза посреди кроссфейда: уходящий трек тоже замолкает, а не доигрывает хвост.
    if (this.fading) this.cancelFade();
    this.el?.pause();
    this.emit("status");
  }

  /** Правда из самого <audio>: на паузе ли он. */
  get paused() {
    return this.el?.paused ?? true;
  }

  /** Идёт ли звук: не на паузе, без ошибки и не доиграл (после ошибки paused бывает false). */
  get sounding(): boolean {
    const el = this.el;
    return !!el && !el.paused && !el.error && !el.ended;
  }

  /** Надо играть, но звука ещё нет: файл грузится, буферизуется или идёт перемотка. */
  get buffering(): boolean {
    const el = this.el;
    if (!el || !el.getAttribute("src") || el.error || el.ended) return false;
    if (!this.wantPlay && el.paused) return false;
    return el.readyState < 3 || el.seeking;
  }

  /** У файла ошибка (не скачался, не тот формат). */
  get failed(): boolean {
    return !!this.el?.error;
  }

  seek(t: number) {
    const el = this.el;
    if (!el) return;
    el.currentTime = Math.max(0, Math.min(t, (el.duration || t) - 0.05));
    this.resetClock(el.currentTime);
  }

  /** Адреса, которые сейчас в <audio>: их нельзя отзывать. */
  inUse(url: string) {
    return this.els.some((el) => el.getAttribute("src") === url);
  }

  get playbackRate() {
    return this.rate;
  }

  get duration() {
    const d = this.el?.duration;
    return d && Number.isFinite(d) ? d : 0;
  }

  get currentTime() {
    return this.el?.currentTime ?? 0;
  }

  private resetClock(t: number) {
    this.rawT = t;
    this.baseT = t;
    this.basePerf = performance.now();
  }

  /** Плавное время для анимаций, секунды. */
  time(): number {
    const el = this.el;
    if (!el) return 0;
    const now = performance.now();
    const ct = el.currentTime;
    if (el.paused) {
      this.resetClock(ct);
      return ct;
    }
    if (ct !== this.rawT) {
      // браузер обновил время — подтягиваемся, не прыгая назад на мелочи
      const predicted = this.baseT + ((now - this.basePerf) / 1000) * el.playbackRate;
      this.rawT = ct;
      this.baseT = Math.abs(predicted - ct) < 0.08 ? Math.max(ct, predicted) : ct;
      this.basePerf = now;
      return this.baseT;
    }
    const est = this.baseT + ((now - this.basePerf) / 1000) * el.playbackRate;
    return Math.min(est, ct + 0.35);
  }

  /** Скорость: смена src сбрасывает playbackRate, поэтому храним и ставим заново при каждой загрузке. */
  setRate(rate: number, keepPitch: boolean) {
    const r = Math.max(0.25, Math.min(4, rate || 1));
    if (r === this.rate && keepPitch === this.keepPitch) return;
    this.rate = r;
    this.keepPitch = keepPitch;
    this.els.forEach((el) => this.applyRate(el));
    if (this.el) this.resetClock(this.el.currentTime);
  }

  private applyRate(el: HTMLAudioElement) {
    el.defaultPlaybackRate = this.rate;
    el.playbackRate = this.rate;
    el.preservesPitch = this.keepPitch;
  }

  setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
    this.applyVolume();
  }
  setMuted(m: boolean) {
    this.muted = m;
    this.applyVolume();
  }
  hush(on: boolean) {
    if (this.hushed === on) return;
    this.hushed = on;
    this.applyVolume();
  }
  private targetVolume() {
    return this.hushed ? 0 : loudness(this.volume, this.muted);
  }
  private applyVolume() {
    const v = this.targetVolume();
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
    else this.els.forEach((el) => (el.volume = v));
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

  /** Кроссфейд в следующий трек: новый играет на втором <audio>. */
  crossfadeTo(url: string, seconds: number) {
    this.ensureGraph();
    if (this.fading) this.cancelFade(); // прошлый переход ещё идёт — его таймер не должен тронуть новый
    if (!this.ctx || this.gains.length < 2) {
      this.load(url);
      this.play();
      return;
    }
    const from = this.active;
    const to = 1 - from;
    const now = this.ctx.currentTime;
    const next = this.els[to];
    const ready = this.preloaded === url && next.getAttribute("src") === url && !next.error;
    this.preloaded = null;
    if (!ready) next.src = url;
    this.applyRate(next);
    next.currentTime = 0;
    this.gains[to].gain.cancelScheduledValues(now);
    this.gains[to].gain.setValueAtTime(0, now);
    this.gains[to].gain.linearRampToValueAtTime(1, now + seconds);
    this.gains[from].gain.cancelScheduledValues(now);
    this.gains[from].gain.setValueAtTime(this.gains[from].gain.value, now);
    this.gains[from].gain.linearRampToValueAtTime(0, now + seconds);
    this.fading = true;
    this.active = to;
    next.play().catch((e) => {
      if ((e as DOMException).name === "NotAllowedError") this.emit("blocked");
      this.emit("status");
    });
    this.resetClock(0);
    this.emit("duration");
    this.fadeTimer = window.setTimeout(() => {
      this.els[from].pause();
      this.els[from].removeAttribute("src");
      this.els[from].load();
      this.fading = false;
      this.fadeTimer = null;
      // Новый трек оказался короче самого перехода — его «конец» пришёлся на кроссфейд.
      if (next.ended) this.emit("ended");
    }, seconds * 1000 + 50);
  }

  private cancelFade() {
    if (this.fadeTimer != null) {
      clearTimeout(this.fadeTimer);
      this.fadeTimer = null;
      const other = this.els[1 - this.active];
      other?.pause();
    }
    this.fading = false;
    if (this.ctx && this.gains.length === 2) {
      const now = this.ctx.currentTime;
      this.gains.forEach((g, i) => {
        g.gain.cancelScheduledValues(now);
        g.gain.setValueAtTime(i === this.active ? 1 : 0, now);
      });
    }
  }

  get isCrossfading() {
    return this.fading;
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

export const engine = new AudioEngine();
