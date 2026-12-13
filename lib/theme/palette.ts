import { rgbToHsl } from "./color";

/**
 * Три разных цвета картинки. Уменьшаем её до 40×40, раскладываем пиксели по корзинам
 * «оттенок × светлота» и берём самые заметные, непохожие друг на друга. null — брать нечего.
 */
export async function paletteOf(url: string): Promise<string[] | null> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const N = 40;
  const cv = document.createElement("canvas");
  cv.width = cv.height = N;
  const ctx = cv.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, N, N);
  const px = ctx.getImageData(0, 0, N, N).data;
  type Bin = { w: number; r: number; g: number; b: number; h: number; l: number };
  const bins = new Map<number, Bin>();
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 128) continue;
    const r = px[i], g = px[i + 1], b = px[i + 2];
    const [h, s, l] = rgbToHsl(r, g, b);
    // совсем белое и чёрное почти не берём — от них фон серый
    const w = (l < 0.07 || l > 0.95 ? 0.05 : 1) * (0.25 + s * s * 3);
    const key = s < 0.12 ? 100 + Math.min(2, Math.floor(l * 3)) : Math.floor(h / 30) * 3 + Math.min(2, Math.floor(l * 3));
    const bin = bins.get(key) ?? { w: 0, r: 0, g: 0, b: 0, h, l };
    bin.w += w;
    bin.r += r * w;
    bin.g += g * w;
    bin.b += b * w;
    bins.set(key, bin);
  }
  const ranked = [...bins.values()]
    .filter((x) => x.w > 0)
    .map((x) => {
      const r = x.r / x.w, g = x.g / x.w, b = x.b / x.w;
      const [h, s, l] = rgbToHsl(r, g, b);
      return { w: x.w, r, g, b, h, s, l };
    })
    .sort((a, b) => b.w - a.w);
  const picked: typeof ranked = [];
  const far = (a: (typeof ranked)[0], b: (typeof ranked)[0]) => {
    const dh = Math.min(Math.abs(a.h - b.h), 360 - Math.abs(a.h - b.h));
    return (a.s > 0.15 && b.s > 0.15 && dh > 28) || Math.abs(a.l - b.l) > 0.22;
  };
  for (const c of ranked) {
    if (picked.length >= 3) break;
    if (picked.every((p) => far(p, c))) picked.push(c);
  }
  if (!picked.length) return null;
  const hex = (r: number, g: number, b: number) =>
    "#" + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
  const out = picked.map((c) => hex(c.r, c.g, c.b));
  // обложка почти однотонная — добираем оттенки светлее и темнее основного
  const k = [1.35, 0.7];
  for (let i = 0; out.length < 3; i++) out.push(hex(picked[0].r * k[i], picked[0].g * k[i], picked[0].b * k[i]));
  return out;
}
