// Цвета: яркость и контраст по WCAG (чтобы текст на фоне читался) и OKLCH —
// в нём меняем тон, сохраняя светлоту и насыщенность «на глаз».

export type Lch = [number, number, number];

function hexToRgb(hex: string): [number, number, number] {
  let h = hex.trim().replace(/^#/, "");
  if (h.length === 3) h = h.replace(/./g, "$&$&");
  // непонятный цвет — середина (как было в проверке контраста)
  if (!/^[0-9a-f]{6}$/i.test(h)) return [128, 128, 128];
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const toLin = (v: number) => {
  v /= 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};
const fromLin = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) * 255;

export function hexToOklch(hex: string): Lch {
  const [R, G, B] = hexToRgb(hex).map(toLin);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const b = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(a, b), ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360];
}

function lchToLinRgb([L, C, H]: Lch): [number, number, number] {
  const a = C * Math.cos((H * Math.PI) / 180);
  const b = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

const inGamut = (rgb: number[]) => rgb.every((v) => v >= -0.0005 && v <= 1.0005);

/** OKLCH → hex. Если цвет не помещается в sRGB — снижаем насыщенность, тон и светлота те же. */
export function oklchToHex(lch: Lch): string {
  let [L, C] = lch;
  const H = lch[2];
  L = Math.max(0, Math.min(1, L));
  let rgb = lchToLinRgb([L, C, H]);
  if (!inGamut(rgb)) {
    let lo = 0;
    let hi = C;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(lchToLinRgb([L, mid, H]))) lo = mid;
      else hi = mid;
    }
    C = lo;
    rgb = lchToLinRgb([L, C, H]);
  }
  const h = (v: number) => Math.max(0, Math.min(255, Math.round(fromLin(Math.max(0, Math.min(1, v)))))).toString(16).padStart(2, "0");
  return `#${h(rgb[0])}${h(rgb[1])}${h(rgb[2])}`;
}

/** Относительная яркость (WCAG) */
export function luminance(hex: string): number {
  // непонятный цвет — середина
  if (!/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex.trim())) return 0.5;
  const [R, G, B] = hexToRgb(hex).map(toLin);
  return 0.2126 * R + 0.7152 * G + 0.0722 * B;
}

export function contrast(a: string, b: string): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Тот же тон, но светлее или темнее — пока контраст с фоном не станет не ниже min. */
export function fitContrast(hex: string, bg: string, min: number): string {
  if (contrast(hex, bg) >= min) return hex;
  const [L, C, H] = hexToOklch(hex);
  const up = luminance(bg) < 0.4;
  let best = hex;
  for (let i = 1; i <= 40; i++) {
    const L2 = up ? L + ((1 - L) * i) / 40 : L - (L * i) / 40;
    best = oklchToHex([L2, C, H]);
    if (contrast(best, bg) >= min) return best;
  }
  return best;
}

export function withAlpha(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

/** Чёрный или белый — что лучше читается на этом фоне. */
export function readableOn(bg: string): "#000000" | "#ffffff" {
  return contrast("#000000", bg) >= contrast("#ffffff", bg) ? "#000000" : "#ffffff";
}

/** Ниже этого контраста текст читается плохо (крупный текст — мягче, чем 3:1 по WCAG). */
export const POOR_CONTRAST = 2.2;

export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return [h, s, l];
}

/** Затемнить/смешать цвет для фона полноэкранного режима. */
export function shade(hex: string, factor: number): string {
  const m = /^#?([0-9a-f]{6})/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  let r = (n >> 16) & 255;
  let g = (n >> 8) & 255;
  let b = n & 255;
  // приглушаем насыщенность, чтобы фон был спокойным, как в ЯМ
  const avg = (r + g + b) / 3;
  r = (r * 0.6 + avg * 0.4) * factor;
  g = (g * 0.6 + avg * 0.4) * factor;
  b = (b * 0.6 + avg * 0.4) * factor;
  const h = (x: number) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}
