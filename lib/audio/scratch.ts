// Звук пластинки: треск, опускание иглы и скретч под рукой. Живёт в своём AudioContext с малой
// задержкой: основной настроен на плавность и отвечал бы на руку слишком поздно.

/** Частота, в которой держим трек для скретча: моно 22 кГц — 3 минуты занимают 16 МБ, а не 60 */
const RATE = 22050;

// Читает трек вперёд и назад со скоростью руки. center — место, куда перемотаем: игла перескакивает
// к нему, когда рука почти стоит (этого не слышно) или когда уехали слишком далеко.
const WORKLET = `
registerProcessor("lira-scratch", class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = null; this.pos = 0; this.center = 0; this.rate = 0; this.want = 0; this.on = false;
    this.gain = 0; this.quiet = 0; this.old = 0; this.mix = 1; this.since = 0;
    this.port.onmessage = ({ data: d }) => {
      if (d.buf) this.buf = d.buf;
      if (d.off) { this.on = false; this.want = 0; }
      if (d.drop) this.buf = null;
      if (d.center != null) {
        this.center = d.center * ${RATE};
        if (!this.on) { this.pos = this.center; this.rate = 0; }
        this.on = true; this.want = d.rate; this.quiet = 0;
      }
    };
  }
  at(p) {
    const b = this.buf, i = Math.floor(p);
    if (i < 0 || i + 1 >= b.length) return 0;
    return b[i] + (b[i + 1] - b[i]) * (p - i);
  }
  process(_, [out]) {
    const n = out[0].length;
    if (!this.buf) return true;
    this.quiet += n; this.since += n;
    // рука замерла — событий больше нет, пластинка стоит
    if (this.quiet > sampleRate * 0.05) this.want *= 0.8;
    const far = Math.abs(this.pos - this.center);
    if (this.mix >= 1 && ((far > ${RATE} * 0.4 && Math.abs(this.rate) < 0.12) || (far > ${RATE} * 4 && this.since > sampleRate * 0.4))) {
      this.old = this.pos; this.pos = this.center; this.mix = 0; this.since = 0;
    }
    const k = 1 - Math.exp(-1 / (sampleRate * 0.012)), g = 1 - Math.exp(-1 / (sampleRate * 0.008)), step = ${RATE} / sampleRate, fade = 1 / (sampleRate * 0.012);
    for (let i = 0; i < n; i++) {
      this.rate += (this.want - this.rate) * k;
      this.gain += ((this.on ? Math.min(1, Math.abs(this.rate) * 1.6) : 0) - this.gain) * g;
      const d = this.rate * step;
      this.pos += d;
      let v = this.at(this.pos);
      if (this.mix < 1) { this.old += d; v = v * this.mix + this.at(this.old) * (1 - this.mix); this.mix += fade; }
      v *= this.gain;
      for (const ch of out) ch[i] = v;
    }
    return true;
  }
});`;

let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let volume = 0;

function audio(): AudioContext | null {
  if (ctx) return ctx;
  try {
    ctx = new AudioContext({ latencyHint: "interactive" });
    out = ctx.createGain();
    out.gain.value = volume;
    out.connect(ctx.destination);
  } catch {
    return null;
  }
  return ctx;
}

// Ничего не звучит — контекст спит и не тратит батарею
let idle: ReturnType<typeof setTimeout> | null = null;
function rest() {
  if (idle) clearTimeout(idle);
  idle = setTimeout(() => {
    if (!crackle && !holding) void ctx?.suspend().catch(() => {});
  }, 2500);
}
function wake() {
  if (idle) clearTimeout(idle);
  const c = audio();
  if (c?.state === "suspended") void c.resume().catch(() => {});
  return c;
}

/** Та же громкость, что у музыки */
export function setVinylVolume(v: number) {
  volume = v;
  if (ctx && out) out.gain.setTargetAtTime(v, ctx.currentTime, 0.02);
}

// ── треск ─────────────────────────────────────────────────────────

let crackle: { src: AudioBufferSourceNode; gain: GainNode; tape: boolean } | null = null;
let noise: AudioBuffer | null = null;

/** Семь секунд шороха и редких щелчков по кругу */
function crackleBuffer(c: AudioContext): AudioBuffer {
  if (noise) return noise;
  const n = Math.round(c.sampleRate * 7);
  noise = c.createBuffer(2, n, c.sampleRate);
  const L = noise.getChannelData(0);
  const R = noise.getChannelData(1);
  let low = 0;
  for (let i = 0; i < n; i++) {
    low += (Math.random() * 2 - 1 - low) * 0.12;
    const hiss = low * 0.035 + (Math.random() * 2 - 1) * 0.0035;
    L[i] = hiss;
    R[i] = hiss * 0.8 + (Math.random() * 2 - 1) * 0.0025;
  }
  const pop = (amp: number, ms: number) => {
    const at = Math.floor(Math.random() * n);
    const len = (c.sampleRate * ms) / 1000;
    const pan = 0.35 + Math.random() * 0.65;
    const flip = Math.random() < 0.5;
    for (let i = 0; i < len * 5; i++) {
      const v = (Math.random() * 1.2 - 0.6 + Math.cos((i / len) * 4)) * Math.exp(-i / len) * amp;
      const k = (at + i) % n;
      L[k] += v * (flip ? pan : 1);
      R[k] += v * (flip ? 1 : pan);
    }
  };
  for (let i = 0; i < 90; i++) pop(0.015 + Math.random() ** 3 * 0.09, 0.15 + Math.random() * 0.4);
  for (let i = 0; i < 9; i++) pop(0.12 + Math.random() * 0.16, 0.5 + Math.random() * 1.1);
  return noise;
}

let hiss: AudioBuffer | null = null;
/** Плёнка: ровное высокое шипение, чуть гуляющее по громкости, без щелчков */
function hissBuffer(c: AudioContext): AudioBuffer {
  if (hiss) return hiss;
  const n = Math.round(c.sampleRate * 6);
  hiss = c.createBuffer(2, n, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = hiss.getChannelData(ch);
    let low = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1;
      low += (w - low) * 0.2;
      d[i] = (w - low) * 0.012 * (1 + 0.15 * Math.sin((i / n) * Math.PI * 6));
    }
  }
  return hiss;
}

/** tape — шипит плёнка, иначе трещит пластинка */
export function setCrackle(on: boolean, level: number, tape: boolean) {
  // пластинку сменили на кассету — старый звук гаснет, новый начинается
  if (on && crackle && crackle.tape !== tape) setCrackle(false, 0, tape);
  if (!on) {
    if (!crackle || !ctx) return;
    const { src, gain } = crackle;
    crackle = null;
    gain.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
    src.stop(ctx.currentTime + 0.6);
    rest();
    return;
  }
  const c = wake();
  if (!c || !out) return;
  if (!crackle) {
    const src = c.createBufferSource();
    src.buffer = tape ? hissBuffer(c) : crackleBuffer(c);
    src.loop = true;
    const gain = c.createGain();
    gain.gain.value = 0;
    src.connect(gain).connect(out);
    src.start(0, Math.random() * 6);
    crackle = { src, gain, tape };
  }
  crackle.gain.gain.setTargetAtTime(level * 2.4, c.currentTime, 0.15);
}

/** Игла коснулась пластинки: глухой стук и короткий шорох */
export function needleDrop(level: number) {
  const c = wake();
  if (!c || !out) return;
  const t = c.currentTime + 0.02;
  const thump = c.createOscillator();
  const tg = c.createGain();
  thump.frequency.setValueAtTime(95, t);
  thump.frequency.exponentialRampToValueAtTime(38, t + 0.12);
  tg.gain.setValueAtTime(0, t);
  tg.gain.linearRampToValueAtTime(level * 0.9, t + 0.006);
  tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
  thump.connect(tg).connect(out);
  thump.start(t);
  thump.stop(t + 0.25);
  const src = c.createBufferSource();
  src.buffer = crackleBuffer(c);
  const g = c.createGain();
  g.gain.setValueAtTime(level * 7, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
  src.connect(g).connect(out);
  src.start(t, Math.random() * 6);
  src.stop(t + 0.55);
  rest();
}

/** Клавиша магнитофона: два коротких щелчка подряд */
export function tapeClick(level: number) {
  const c = wake();
  if (!c || !out) return;
  for (const [after, amp, freq] of [
    [0.02, 1, 1500],
    [0.075, 0.55, 900],
  ]) {
    const t = c.currentTime + after;
    const src = c.createBufferSource();
    src.buffer = hissBuffer(c);
    const band = c.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = freq;
    band.Q.value = 1.2;
    const g = c.createGain();
    g.gain.setValueAtTime(level * amp * 90, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.035);
    src.connect(band).connect(g).connect(out);
    src.start(t, Math.random() * 5);
    src.stop(t + 0.05);
  }
  rest();
}

// ── скретч ────────────────────────────────────────────────────────

let node: Promise<AudioWorkletNode | null> | null = null;
let ready: AudioWorkletNode | null = null;
let holding = false;
let loaded: string | null = null;
let loading: string | null = null;
let drop: ReturnType<typeof setTimeout> | null = null;
/** Устройство разбирает трек слишком долго — до перезагрузки больше не мучаем */
let slow = false;

function worklet(c: AudioContext) {
  return (node ??= (async () => {
    const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
    try {
      await c.audioWorklet.addModule(url);
      const w = new AudioWorkletNode(c, "lira-scratch", { numberOfInputs: 0, outputChannelCount: [2] });
      w.connect(out!);
      return (ready = w);
    } catch (e) {
      console.warn("Скретч недоступен", e);
      return null;
    } finally {
      URL.revokeObjectURL(url);
    }
  })());
}

/** Взялись за пластинку: разбираем трек, чтобы он зазвучал под рукой. */
export async function holdRecord(id: string, url: () => Promise<string | null>) {
  if (slow) return;
  const c = wake();
  if (!c) return;
  holding = true;
  if (drop) clearTimeout(drop);
  const w = await worklet(c);
  if (!w || loaded === id || loading === id) return;
  loading = id;
  loaded = null;
  w.port.postMessage({ drop: true });
  const t0 = performance.now();
  try {
    const u = await url();
    if (!u) return;
    const bytes = await (await fetch(u)).arrayBuffer();
    const t1 = performance.now();
    const b = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes);
    if (performance.now() - t1 > 4000) slow = true;
    if (loading !== id) return; // пока разбирали, трек сменился
    const mono = new Float32Array(b.length);
    for (let ch = 0; ch < b.numberOfChannels; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < d.length; i++) mono[i] += d[i] / b.numberOfChannels;
    }
    w.port.postMessage({ buf: mono }, [mono.buffer]);
    loaded = id;
  } catch (e) {
    console.warn("Трек для скретча не разобрался", Math.round(performance.now() - t0), e);
  } finally {
    if (loading === id) loading = null;
  }
}

/** at — место в треке, с; rate — скорость руки: 1 — как играет, −1 — назад */
export function moveRecord(at: number, rate: number) {
  ready?.port.postMessage({ center: at, rate: Math.max(-3.5, Math.min(3.5, rate)) });
}

export function releaseRecord() {
  holding = false;
  ready?.port.postMessage({ off: true });
  rest();
  if (drop) clearTimeout(drop);
  // память держим минуту: вдруг покрутят ещё
  drop = setTimeout(() => {
    loaded = null;
    ready?.port.postMessage({ drop: true });
  }, 60_000);
}
