"use client";
// Из цветов обложки — сетка цветных точек живого фона.

export type Lab = [number, number, number];
export type Tone = "dark" | "bright" | "own";

export function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})/i.exec(hex);
  if (!m) return [80, 90, 255];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export /** sRGB hex → OKLab: в нём смешиваем цвета, чтобы переходы не уходили в грязно-серый. */
function hexToLab(hex: string): Lab {
  const lin = (v: number) => {
    v /= 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const [R, G, B] = hexToRgb(hex).map(lin);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** Детерминированный «случай» по числу: одинаковые цвета дают одинаковую сетку. */
function rnd(seed: number, k: number): number {
  const x = Math.sin(seed * 91.345 + k * 47.853 + 13.17) * 43758.5453;
  return x - Math.floor(x);
}
function seedOf(key: string): number {
  let h = 7;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) % 9973;
  return h;
}

export interface MeshNode {
  ox: number;
  oy: number;
  ph1: number;
  ph2: number;
  f: number;
  /** второй цвет узла: узел всё время перетекает между col и col2 */
  col: Lab;
  col2: Lab;
  /** скорость и фаза перетекания цвета */
  fc: number;
  ph3: number;
}

/** Сетка 4×4: узлы — цвета обложки и немного тени, внутренние узлы чуть сдвинуты случайно. */
export function buildMesh(colors: string[], tone: Tone): MeshNode[] {
  const seed = seedOf(colors.join(","));
  if (tone === "own") return meshOf(seed, ownShades(hexToLab(colors[0] ?? "#202024")), null, 0);
  const labs = (colors.length ? colors : ["#4d7cff"]).map(hexToLab);
  // совсем серые цвета обложки дают грязные пятна — берём цветные, если они есть;
  // если цветной всего один, добавляем следующий по насыщенности, чтобы фон не был одноцветным
  const chroma = (c: Lab) => Math.hypot(c[1], c[2]);
  const colorful = labs.filter((c) => chroma(c) >= 0.03);
  if (colorful.length === 1) {
    const next = labs.filter((c) => !colorful.includes(c)).sort((x, y) => chroma(y) - chroma(x))[0];
    if (next) colorful.push(next);
  }
  const pal = (colorful.length ? colorful : labs).map(([L, a, b]): Lab =>
    tone === "dark" ? [Math.min(0.5, Math.max(0.18, 0.16 + L * 0.38)), a * 1.1, b * 1.1] : [Math.min(0.62, Math.max(0.26, 0.22 + L * 0.45)), a * 1.1, b * 1.1],
  );
  const p0 = pal[0];
  const dark: Lab = tone === "dark" ? [0.12, p0[1] * 0.4, p0[2] * 0.4] : [0.2, p0[1] * 0.5, p0[2] * 0.5];
  return meshOf(seed, pal, dark, tone === "dark" ? 0.45 : 0.3);
}

/** Свой цвет: он сам, светлее, темнее и чуть другие оттенки — фон живой, но остаётся этого цвета */
function ownShades([L, a, b]: Lab): Lab[] {
  const tint = (l: number, deg: number): Lab => {
    const r = (deg * Math.PI) / 180;
    return [Math.min(1, Math.max(0.05, L + l)), a * Math.cos(r) - b * Math.sin(r), a * Math.sin(r) + b * Math.cos(r)];
  };
  return [tint(0, 0), tint(0.09, 14), tint(-0.12, -8), tint(-0.06, -16), tint(0.03, 8)];
}

/** Раскрасить сетку 4×4; dark — тень, её доля — darkShare */
function meshOf(seed: number, pal: Lab[], shadow: Lab | null, darkShare: number): MeshNode[] {
  const dark = shadow ?? pal[0];
  const nodes: MeshNode[] = [];
  for (let k = 0; k < 16; k++) {
    const pick = (a: number, b: number) => (rnd(seed, a + k) < darkShare ? dark : pal[Math.floor(rnd(seed, b + k) * pal.length) % pal.length]);
    const col = pick(60, 80);
    let col2 = pick(200, 220);
    // второй цвет — другой, иначе узлу нечего менять
    if (col2 === col) col2 = col === dark ? pal[k % pal.length] : pal.length > 1 ? pal[(pal.indexOf(col) + 1) % pal.length] : dark;
    nodes.push({
      ox: (rnd(seed, 100 + k) - 0.5) * 0.1,
      oy: (rnd(seed, 120 + k) - 0.5) * 0.1,
      ph1: rnd(seed, 140 + k) * Math.PI * 2,
      ph2: rnd(seed, 160 + k) * Math.PI * 2,
      f: 0.6 + rnd(seed, 180 + k) * 0.6,
      col,
      col2,
      fc: 0.25 + rnd(seed, 240 + k) * 0.35,
      ph3: rnd(seed, 260 + k) * Math.PI * 2,
    });
  }
  return nodes;
}
