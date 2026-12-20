// Аудиодвижок: загрузка, воспроизведение, предзагрузка и кроссфейд на двух <audio>.
// Цепочка обработки звука — graph.ts, плавные часы для текста — clock.ts.
import type { SoundFx } from "../types";
import { SmoothClock } from "./clock";
import { SoundGraph } from "./graph";

/** status — что-то поменялось в состоянии <audio> (играет / пауза / догружается) */
type EngineEvent = "ended" | "duration" | "error" | "status" | "blocked";

const STATUS_EVENTS = ["play", "pause", "playing", "waiting", "stalled", "canplay", "canplaythrough", "loadstart", "loadeddata", "seeking", "seeked", "emptied", "ended", "error"];

/** Положение ползунка → громкость звука. Квадрат — ближе к восприятию; так же должно звучать всё, что играет мимо движка. */
export const loudness = (volume: number, muted: boolean) => (muted ? 0 : volume * volume);

class AudioEngine {
  private els: HTMLAudioElement[] = [];
  private graph = new SoundGraph();
  private clock = new SmoothClock();
  private active = 0;
  private listeners = new Map<EngineEvent, Set<() => void>>();
  private volume = 0.8;
  private muted = false;
  /** Пластинку держат рукой: трек идёт дальше, но молча — слышен скретч */
  private hushed = false;
  private dim = 1;
  private fading = false;
  private fadeTimer: number | null = null;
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

  private ensureGraph() {
    this.ensureEls();
    this.graph.open(this.els, this.active, this.targetVolume());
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
      this.graph.solo(this.active);
      idle.currentTime = startAt;
      this.applyRate(idle);
      this.clock.reset(startAt);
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
    this.clock.reset(startAt);
  }

  async play() {
    this.ensureGraph();
    const el = this.el;
    if (!el || !el.src) return;
    this.wantPlay = true;
    this.emit("status");
    if (el.paused) this.graph.rise(this.targetVolume());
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
    this.clock.reset(el.currentTime);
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
    this.clock.reset(el.currentTime);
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

  /** Плавное время для анимаций, секунды. */
  time(): number {
    return this.el ? this.clock.time(this.el) : 0;
  }

  /** Скорость: смена src сбрасывает playbackRate, поэтому храним и ставим заново при каждой загрузке. */
  setRate(rate: number, keepPitch: boolean) {
    const r = Math.max(0.25, Math.min(4, rate || 1));
    if (r === this.rate && keepPitch === this.keepPitch) return;
    this.rate = r;
    this.keepPitch = keepPitch;
    this.els.forEach((el) => this.applyRate(el));
    if (this.el) this.clock.reset(this.el.currentTime);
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
  /** Таймер сна: звук тает к концу (1 — обычный), сама громкость не меняется */
  setDim(k: number) {
    if (this.dim === k) return;
    this.dim = k;
    this.applyVolume();
  }
  private targetVolume() {
    return this.hushed ? 0 : loudness(this.volume, this.muted) * this.dim;
  }
  private applyVolume() {
    const v = this.targetVolume();
    if (!this.graph.setVolume(v)) this.els.forEach((el) => (el.volume = v));
  }

  setEq(gains: number[], enabled: boolean) {
    this.graph.setEq(gains, enabled);
  }

  setFx(fx: SoundFx, level: number) {
    this.graph.setFx(fx, level);
  }

  /** Кроссфейд в следующий трек: новый играет на втором <audio>. */
  crossfadeTo(url: string, seconds: number) {
    this.ensureGraph();
    if (this.fading) this.cancelFade(); // прошлый переход ещё идёт — его таймер не должен тронуть новый
    if (!this.graph.canFade) {
      this.load(url);
      this.play();
      return;
    }
    const from = this.active;
    const to = 1 - from;
    const next = this.els[to];
    const ready = this.preloaded === url && next.getAttribute("src") === url && !next.error;
    this.preloaded = null;
    if (!ready) next.src = url;
    this.applyRate(next);
    next.currentTime = 0;
    this.graph.cross(from, to, seconds);
    this.fading = true;
    this.active = to;
    next.play().catch((e) => {
      if ((e as DOMException).name === "NotAllowedError") this.emit("blocked");
      this.emit("status");
    });
    this.clock.reset(0);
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
    this.graph.solo(this.active);
  }

  get isCrossfading() {
    return this.fading;
  }

  /** Спектр без сглаживания (0–255 по корзинам) и ширина корзины в Гц — для детектора долей. */
  spectrum() {
    return this.graph.spectrum();
  }

  /** Энергия диапазона частот 0–1 (для визуализатора и пульса). */
  energy(fromHz: number, toHz: number) {
    return this.graph.energy(fromHz, toHz);
  }
}

export const engine = new AudioEngine();
