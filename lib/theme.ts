// Цвет всего сайта от одного базового: акцент, фон, зарево, логотип, меш, иконка вкладки.
// Фирменный розовый даёт ровно палитру бренда; любой другой цвет — та же палитра,
// повёрнутая на его тон (светлота и соотношения сохраняются). Серый — серо-белый сайт.
import { hexToOklch, oklchToHex, withAlpha, type Lch } from "./color";
import { BRAND, BRAND_MESH } from "./brand";

export interface Theme {
  /** базовый цвет (или «grey» для серо-белой темы) — чтобы не пересчитывать одно и то же */
  key: string;
  vars: Record<string, string>;
  mesh: string[];
  logo: string[];
  accent: string;
  bg: string;
}

/** Ступени логотипа: от светлого «горизонта» к почти чёрной плитке */
const LOGO_BRAND = ["#fff6fd", "#f8d2f3", "#ee70e1", "#d23ac6", "#4c1048", "#140c19", "#0c0b12"];
// нейтральные ступени фона (светлота и чуть-чуть цвета)
const RAMP: Record<string, string> = {
  "--bg": "#090a10",
  "--bg-1": "#10111a",
  "--bg-2": "#151620",
  "--bg-3": "#20212d",
  "--bg-4": "#2a2b38",
  "--app-bg": "#050509",
};

const BRAND_LCH = hexToOklch(BRAND.pink);
/** Насыщенность, ниже которой цвет считаем серым */
const GREY_C = 0.05;

export function isBrand(hex: string) {
  return hex.toLowerCase() === BRAND.pink;
}

/** Самый «цветной» из цветов обложки; все серые — null (сайт станет серо-белым). */
export function pickBase(colors: string[]): string | null {
  let best: string | null = null;
  let bestScore = 0;
  for (const c of colors) {
    const [L, C] = hexToOklch(c);
    if (C < GREY_C) continue;
    // совсем тёмные и совсем светлые цвета дают грязный акцент — им меньше веса
    const score = C * (1 - Math.abs(L - 0.6) * 0.8);
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

export function buildTheme(base: string | null): Theme {
  const vars: Record<string, string> = {};
  if (base && isBrand(base)) {
    Object.assign(vars, RAMP, {
      "--accent": "#f02acb",
      "--accent-hover": "#f55bd7",
      "--accent-ink": "#16040f",
      "--accent-soft": withAlpha("#f02acb", 0.16),
      "--brand-purple": BRAND.purple,
      "--brand-lavender": BRAND.lavender,
    });
    LOGO_BRAND.forEach((c, i) => (vars[`--logo-${i + 1}`] = c));
    return { key: BRAND.pink, vars, mesh: BRAND_MESH, logo: LOGO_BRAND, accent: BRAND.pink, bg: RAMP["--bg"] };
  }

  const lch: Lch | null = base ? hexToOklch(base) : null;
  const grey = !lch || lch[1] < GREY_C;
  const H = lch ? lch[2] : 0;
  const d = H - BRAND_LCH[2];
  // насыщенность темы — от насыщенности цвета: приглушённая обложка даёт приглушённую тему
  const k = grey ? 0 : Math.max(0.45, Math.min(1.1, lch![1] / 0.2));
  const turn = (hex: string): string => {
    const [L, C, h] = hexToOklch(hex);
    return oklchToHex([L, C * k, h + d]);
  };

  for (const [name, hex] of Object.entries(RAMP)) {
    const [L, C] = hexToOklch(hex);
    vars[name] = oklchToHex([L, grey ? 0 : C, H]);
  }
  const accentL = grey ? 0.9 : Math.max(0.62, Math.min(0.8, lch![0]));
  const accent = oklchToHex([accentL, grey ? 0 : BRAND_LCH[1] * k, H]);
  vars["--accent"] = accent;
  vars["--accent-hover"] = oklchToHex([Math.min(0.97, accentL + 0.05), grey ? 0 : BRAND_LCH[1] * k * 0.85, H]);
  vars["--accent-ink"] = oklchToHex([0.15, grey ? 0 : 0.041 * k, H]);
  vars["--accent-soft"] = withAlpha(accent, grey ? 0.12 : 0.16);
  vars["--brand-purple"] = turn(BRAND.purple);
  vars["--brand-lavender"] = turn(BRAND.lavender);
  const logo = LOGO_BRAND.map(turn);
  logo.forEach((c, i) => (vars[`--logo-${i + 1}`] = c));
  const mesh = grey ? ["#9a9aa2", "#5c5c66", "#26262c", "#c8c8d0"] : BRAND_MESH.map(turn);
  return { key: grey ? "grey" : base!.toLowerCase(), vars, mesh, logo, accent, bg: vars["--bg"] };
}

/** Иконка вкладки в цветах темы — тот же логотип, что в боковой панели. */
export function faviconSvg(logo: string[], mark: string): string {
  const stops = [0, 0.3, 0.5, 0.62, 0.76, 0.9, 1].map((o, i) => `<stop offset="${o}" stop-color="${logo[i]}"/>`).join("");
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">` +
    `<defs><radialGradient id="h" cx="50" cy="108" r="64" gradientUnits="userSpaceOnUse" gradientTransform="translate(50 108) scale(1.7 1) translate(-50 -108)">${stops}</radialGradient></defs>` +
    `<rect width="100" height="100" rx="22" fill="${logo[6]}"/><rect width="100" height="100" rx="22" fill="url(#h)"/>` +
    `<path fill="#fff" d="${mark}"/></svg>`
  );
}
