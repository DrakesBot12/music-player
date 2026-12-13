"use client";
// Цвет пластинки и кассеты из обложки и «случай», одинаковый у одного трека.

/** Самый насыщенный цвет обложки, притемнённый так, чтобы белый текст на нём читался */
export function vinylOf(colors: string[]): string {
  let best = [24, 24, 28];
  let top = 14;
  for (const c of colors) {
    const n = parseInt(c.slice(1, 7), 16);
    if (Number.isNaN(n)) continue;
    const rgb = [n >> 16, (n >> 8) & 255, n & 255];
    const chroma = Math.max(...rgb) - Math.min(...rgb);
    if (chroma > top) [top, best] = [chroma, rgb];
  }
  const light = (best[0] * 0.3 + best[1] * 0.59 + best[2] * 0.11) / 62;
  const k = 1 / Math.max(1, light, Math.max(...best) / 150);
  return `rgb(${best.map((v) => Math.round(v * k)).join(" ")})`;
}

/** Случайные числа, но у одного и того же трека всегда одни и те же */
export function seeded(seed: string) {
  const g = { h: 2166136261 };
  for (const c of seed) g.h = Math.imul(g.h ^ c.charCodeAt(0), 16777619);
  return () => {
    g.h = (Math.imul(g.h ^ (g.h >>> 15), 2246822519) + 1) | 0;
    return ((g.h ^ (g.h >>> 13)) >>> 0) / 4294967296;
  };
}
