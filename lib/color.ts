// Яркость и контраст цветов (по WCAG) — чтобы текст на фоне читался.

function rgb(hex: string): [number, number, number] | null {
  let h = hex.trim().replace(/^#/, "");
  if (h.length === 3) h = h.replace(/./g, "$&$&");
  if (!/^[0-9a-f]{6}$/i.test(h)) return null;
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Относительная яркость 0–1. Непонятный цвет — середина. */
export function luminance(hex: string): number {
  const c = rgb(hex);
  if (!c) return 0.5;
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Контраст двух цветов: 1 (одинаковые) … 21 (чёрный на белом). */
export function contrast(a: string, b: string): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Чёрный или белый — что лучше читается на этом фоне. */
export function readableOn(bg: string): "#000000" | "#ffffff" {
  return contrast("#000000", bg) >= contrast("#ffffff", bg) ? "#000000" : "#ffffff";
}

/** Ниже этого контраста текст читается плохо (крупный текст — мягче, чем 3:1 по WCAG). */
export const POOR_CONTRAST = 2.2;
