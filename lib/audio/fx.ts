// Обработка звука: «как из соседней комнаты», «под водой» и другие. Узлы Web Audio между эквалайзером и громкостью.
import type { SoundFx } from "../types";

export const FX: { id: SoundFx; name: string; hint: string }[] = [
  { id: "off", name: "Обычный", hint: "Как записано" },
  { id: "room", name: "Из соседней комнаты", hint: "Глухо, через стену" },
  { id: "car", name: "В машине", hint: "Много баса, мало верхов" },
  { id: "stadium", name: "На стадионе", hint: "Огромное эхо" },
  { id: "water", name: "Под водой", hint: "Глухо и плывёт" },
  { id: "radio", name: "Старое радио", hint: "Узкий хриплый звук" },
  { id: "phone", name: "Телефон", hint: "Как в трубке" },
  { id: "hall", name: "Реверберация", hint: "Мягкое эхо зала" },
];
export const FX_LEVEL = 0.6;

export interface FxChain {
  input: AudioNode;
  output: GainNode;
  /** Сила 0–1 */
  set(level: number, glide: number): void;
  stop(): void;
}

/** Плавно между a и b по силе эффекта; частоты — по логарифму, как их слышит ухо */
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const hz = (a: number, b: number, k: number) => a * (b / a) ** k;

/** Отклик помещения: затухающий шум, верх гаснет раньше низа */
function impulse(ctx: BaseAudioContext, seconds: number, dark: number) {
  const n = Math.round(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let low = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      low += (Math.random() * 2 - 1 - low) * mix(0.9, dark, Math.sqrt(t));
      d[i] = low * Math.exp(-6.2 * t) * Math.min(1, i / (ctx.sampleRate * 0.004));
    }
  }
  return buf;
}

/** Насыщение: мягко сминает пики */
function crunch(amount: number) {
  const curve = new Float32Array(1025);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / 512 - 1) * amount;
    curve[i] = Math.tanh(x) / Math.tanh(amount);
  }
  return curve;
}

export function buildFx(ctx: BaseAudioContext, fx: SoundFx): FxChain {
  const input = ctx.createGain();
  const output = ctx.createGain();
  const running: OscillatorNode[] = [];
  const sets: ((k: number, put: (p: AudioParam, v: number) => void) => void)[] = [];
  let tail: AudioNode = input;

  const then = <T extends AudioNode>(node: T): T => {
    tail.connect(node);
    tail = node;
    return node;
  };
  const filter = (type: BiquadFilterType, from: number, to: number, o: { q?: number; gain?: number } = {}) => {
    const b = then(ctx.createBiquadFilter());
    b.type = type;
    b.Q.value = o.q ?? 0.7;
    sets.push((k, put) => {
      put(b.frequency, hz(from, to, k));
      if (o.gain != null) put(b.gain, o.gain * k);
    });
    return b;
  };
  const mono = () => {
    const g = then(ctx.createGain());
    g.channelCount = 1;
    g.channelCountMode = "explicit";
  };
  /** Эхо помещения рядом с прямым звуком */
  const reverb = (seconds: number, dark: number, wet: number, dry: number, o: { delay?: number; cut?: number } = {}) => {
    const from = tail;
    const sum = ctx.createGain();
    const direct = ctx.createGain();
    const echo = ctx.createGain();
    const pre = ctx.createDelay(0.5);
    const cut = ctx.createBiquadFilter();
    const room = ctx.createConvolver();
    pre.delayTime.value = o.delay ?? 0;
    cut.type = "highpass";
    cut.frequency.value = o.cut ?? 140;
    room.buffer = impulse(ctx, seconds, dark);
    from.connect(direct).connect(sum);
    from.connect(pre).connect(cut).connect(room).connect(echo).connect(sum);
    sets.push((k, put) => {
      put(direct.gain, mix(1, dry, k));
      put(echo.gain, wet * k);
    });
    tail = sum;
  };
  const drive = (amount: number) => {
    const sh = then(ctx.createWaveShaper());
    sh.curve = crunch(amount);
    sh.oversample = "2x";
  };
  const volume = (to: number, from = 1) => {
    const g = then(ctx.createGain());
    sets.push((k, put) => put(g.gain, mix(from, to, k)));
  };
  const lfo = (rate: number, depth: number, target: AudioParam) => {
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.frequency.value = rate;
    osc.connect(amp).connect(target);
    osc.start();
    running.push(osc);
    sets.push((k, put) => put(amp.gain, depth * k));
  };

  if (fx === "room") {
    filter("lowpass", 6000, 300);
    filter("lowpass", 9000, 520);
    filter("peaking", 160, 160, { gain: 4, q: 0.9 });
    reverb(0.5, 0.2, 0.5, 0.8);
    volume(1.25);
  } else if (fx === "car") {
    filter("lowshelf", 90, 90, { gain: 8 });
    filter("peaking", 240, 240, { gain: 3.5, q: 1 });
    filter("peaking", 2600, 2600, { gain: -5, q: 0.8 });
    filter("lowpass", 16000, 3200);
    reverb(0.22, 0.4, 0.42, 0.85, { cut: 200 });
    volume(0.72);
  } else if (fx === "stadium") {
    filter("highpass", 30, 90);
    filter("highshelf", 5000, 5000, { gain: -5 });
    reverb(4.2, 0.12, 1.5, 0.45, { delay: 0.09, cut: 170 });
    volume(1.25);
  } else if (fx === "water") {
    const deep = filter("lowpass", 5000, 380, { q: 3 });
    filter("lowpass", 8000, 700);
    lfo(0.23, 900, deep.detune);
    // плывущая высота — звук идёт через дрожащую задержку
    const wave = then(ctx.createDelay(0.1));
    wave.delayTime.value = 0.02;
    lfo(0.6, 0.0035, wave.delayTime);
    reverb(1.6, 0.06, 0.8, 0.7, { cut: 60 });
    volume(1.35);
  } else if (fx === "radio") {
    mono();
    filter("highpass", 60, 420);
    filter("highpass", 60, 300);
    filter("lowpass", 12000, 3000);
    filter("peaking", 1500, 1500, { gain: 6, q: 0.9 });
    drive(3.2);
    filter("lowpass", 14000, 3800);
    volume(0.45, 0.55);
  } else if (fx === "phone") {
    mono();
    filter("highpass", 80, 700);
    filter("highpass", 80, 600);
    filter("lowpass", 12000, 2700);
    filter("lowpass", 14000, 3000);
    filter("peaking", 1900, 1900, { gain: 8, q: 1.4 });
    drive(1.6);
    volume(0.7, 0.8);
  } else if (fx === "hall") {
    filter("highshelf", 6000, 6000, { gain: -3 });
    reverb(2.8, 0.2, 1.1, 0.75, { delay: 0.025 });
    volume(1.15);
  }
  tail.connect(output);

  return {
    input,
    output,
    set(level, glide) {
      const k = Math.max(0, Math.min(1, level));
      const now = ctx.currentTime;
      const put = (p: AudioParam, v: number) => (glide ? p.setTargetAtTime(v, now, glide) : p.setValueAtTime(v, now));
      for (const f of sets) f(k, put);
    },
    stop() {
      running.forEach((o) => o.stop());
      input.disconnect();
      output.disconnect();
    },
  };
}
