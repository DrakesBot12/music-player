// Разбор звука трека: шесть чисел, по которым треки можно сравнивать на слух —
// громкость, плотность ударов, темп, яркость, перепады громкости, лад (мажор/минор).
// Считается в браузере, файл никуда не уходит.

const RATE = 22050;
const N = 1024;
const HOP = 512;
/** Разбираем не весь трек, а минуту из середины: вступления и концовки сбивают */
const SECONDS = 60;

export const FEATURES = 6;

/** БПФ на месте: re и im длиной N (степень двойки). */
function fft(re: Float32Array, im: Float32Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const half = len >> 1;
    for (let k = 0; k < half; k++) {
      const wr = Math.cos(ang * k);
      const wi = Math.sin(ang * k);
      for (let i = k; i < n; i += len) {
        const j = i + half;
        const tr = re[j] * wr - im[j] * wi;
        const ti = re[j] * wi + im[j] * wr;
        re[j] = re[i] - tr;
        im[j] = im[i] - ti;
        re[i] += tr;
        im[i] += ti;
      }
    }
  }
}

const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
function corr(a: number[], b: number[]) {
  const ma = a.reduce((x, y) => x + y, 0) / a.length;
  const mb = b.reduce((x, y) => x + y, 0) / b.length;
  let ab = 0;
  let aa = 0;
  let bb = 0;
  a.forEach((x, i) => {
    ab += (x - ma) * (b[i] - mb);
    aa += (x - ma) ** 2;
    bb += (b[i] - mb) ** 2;
  });
  return ab / (Math.sqrt(aa * bb) || 1);
}

/** Измерения как есть: [громкость дБ, удары, темп, яркость Гц, перепады дБ, лад]. */
export function measure(x: Float32Array, rate = RATE): number[] {
  const win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
  const frames = Math.max(1, Math.floor((x.length - N) / HOP));
  const re = new Float32Array(N);
  const im = new Float32Array(N);
  let prev = new Float32Array(N / 2);
  let mag = new Float32Array(N / 2);
  const flux = new Float32Array(frames);
  const loud: number[] = [];
  const chroma = Array<number>(12).fill(0);
  const pitch = Array.from({ length: N / 2 }, (_, k) => {
    const hz = (k * rate) / N;
    return hz < 110 || hz > 2000 ? -1 : ((Math.round(12 * Math.log2(hz / 440)) % 12) + 21) % 12; // 0 — до
  });
  let bright = 0;
  let total = 0;
  for (let f = 0; f < frames; f++) {
    let e = 0;
    for (let i = 0; i < N; i++) {
      const v = x[f * HOP + i];
      e += v * v;
      re[i] = v * win[i];
      im[i] = 0;
    }
    loud.push(10 * Math.log10(e / N + 1e-10));
    fft(re, im);
    let up = 0;
    for (let k = 1; k < N / 2; k++) {
      const m = Math.log1p(100 * Math.hypot(re[k], im[k]));
      mag[k] = m;
      up += Math.max(0, m - prev[k]);
      bright += m * k;
      total += m;
      if (pitch[k] >= 0) chroma[pitch[k]] += m * m;
    }
    flux[f] = f ? up / (N / 2) : 0;
    [prev, mag] = [mag, prev];
  }
  const sorted = [...loud].sort((a, b) => a - b);
  const q = (p: number) => sorted[Math.floor((sorted.length - 1) * p)];
  const mean = flux.reduce((a, b) => a + b, 0) / frames;

  // темп: насколько удары похожи сами на себя со сдвигом; у середины диапазона небольшое преимущество
  const fps = rate / HOP;
  let tempo = 110;
  let best = -Infinity;
  for (let bpm = 60; bpm <= 190; bpm++) {
    const lag = (60 * fps) / bpm;
    const lo = Math.floor(lag);
    const part = lag - lo;
    let s = 0;
    for (let i = lo + 1; i < frames; i++) s += (flux[i] - mean) * ((flux[i - lo] - mean) * (1 - part) + (flux[i - lo - 1] - mean) * part);
    s = (s / (frames - lo)) * Math.exp(-0.5 * (Math.log2(bpm / 120) / 0.7) ** 2);
    if (s > best) {
      best = s;
      tempo = bpm;
    }
  }
  const key = (p: number[]) => Math.max(...p.map((_, r) => corr(chroma, p.map((__, i) => p[(i - r + 12) % 12]))));
  return [q(0.5), mean, tempo, ((bright / (total || 1)) * rate) / N, q(0.9) - q(0.1), key(MAJOR) - key(MINOR)];
}

/** Файл → измерения. null — браузер не смог его раскодировать. */
export async function analyzeAudio(blob: Blob): Promise<number[] | null> {
  try {
    // этот контекст ничего не играет: он нужен, чтобы сразу получить нужную частоту
    const ctx = new OfflineAudioContext(1, 1, RATE);
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
    const len = Math.min(buf.length, SECONDS * RATE);
    const from = Math.floor((buf.length - len) / 2);
    const mono = new Float32Array(len);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) mono[i] += d[from + i] / buf.numberOfChannels;
    }
    const out = measure(mono);
    return out.every(Number.isFinite) ? out : null;
  } catch (e) {
    console.warn("Звук не разобрался", e);
    return null;
  }
}
