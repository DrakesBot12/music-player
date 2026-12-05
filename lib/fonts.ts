// Шрифты: Google Fonts (подгружаются по запросу), свои файлы из fonts/, системные.

/** Шрифты Google с кириллицей (и несколько для корейского/китайского). */
export const GOOGLE_FONTS: { name: string; tag: string }[] = [
  { name: "Manrope", tag: "гротеск" },
  { name: "Inter", tag: "гротеск" },
  { name: "Montserrat", tag: "гротеск" },
  { name: "Golos Text", tag: "гротеск" },
  { name: "Onest", tag: "гротеск" },
  { name: "Geologica", tag: "гротеск" },
  { name: "Rubik", tag: "гротеск" },
  { name: "Nunito", tag: "округлый" },
  { name: "Comfortaa", tag: "округлый" },
  { name: "Jost", tag: "геометрия" },
  { name: "Raleway", tag: "геометрия" },
  { name: "Exo 2", tag: "техно" },
  { name: "Unbounded", tag: "широкий" },
  { name: "Russo One", tag: "акцидентный" },
  { name: "Dela Gothic One", tag: "акцидентный" },
  { name: "Rubik Mono One", tag: "акцидентный" },
  { name: "Tektur", tag: "техно" },
  { name: "Oswald", tag: "узкий" },
  { name: "Roboto Condensed", tag: "узкий" },
  { name: "PT Sans Narrow", tag: "узкий" },
  { name: "Playfair Display", tag: "антиква" },
  { name: "Cormorant Garamond", tag: "антиква" },
  { name: "PT Serif", tag: "антиква" },
  { name: "Lora", tag: "антиква" },
  { name: "Prata", tag: "антиква" },
  { name: "Yeseva One", tag: "антиква" },
  { name: "Old Standard TT", tag: "антиква" },
  { name: "Caveat", tag: "рукописный" },
  { name: "Marck Script", tag: "рукописный" },
  { name: "Bad Script", tag: "рукописный" },
  { name: "Neucha", tag: "рукописный" },
  { name: "Amatic SC", tag: "рукописный" },
  { name: "Lobster", tag: "декоративный" },
  { name: "Ruslan Display", tag: "декоративный" },
  { name: "Press Start 2P", tag: "пиксельный" },
  { name: "Noto Sans KR", tag: "корейский" },
  { name: "Nanum Pen Script", tag: "корейский" },
  { name: "Black Han Sans", tag: "корейский" },
  { name: "Noto Sans SC", tag: "китайский" },
  { name: "ZCOOL KuaiLe", tag: "китайский" },
  { name: "Ma Shan Zheng", tag: "китайский" },
];

/** Встроенные в приложение (через next/font) — грузить не нужно. */
export const BUILTIN_FONTS: { name: string; css: string }[] = [
  { name: "Manrope (по умолчанию)", css: "var(--font-ui)" },
  { name: "PT Sans Narrow", css: "var(--font-narrow)" },
  { name: "Oswald", css: "var(--font-condensed)" },
];

const loaded = new Set<string>();
const loading = new Map<string, Promise<boolean>>();

export function fontCss(name: string) {
  return `'${name.replace(/'/g, "")}'`;
}

const ALL_STYLES = [100, 200, 300, 400, 500, 600, 700, 800, 900].flatMap((w) => [`${w}`, `${w}italic`]).join(",");

/**
 * Подгрузить семейство с Google Fonts.
 * Старый API css?family= сам отдаёт только существующие начертания — один запрос на шрифт
 * (css2 отвечает ошибкой, если попросить жирность или курсив, которых у шрифта нет).
 */
export function loadGoogleFont(name: string): Promise<boolean> {
  if (loaded.has(name)) return Promise.resolve(true);
  const hit = loading.get(name);
  if (hit) return hit;
  const fam = encodeURIComponent(name).replace(/%20/g, "+");
  const urls = [
    `https://fonts.googleapis.com/css?family=${fam}:${ALL_STYLES}&display=swap`,
    `https://fonts.googleapis.com/css2?family=${fam}&display=swap`,
  ];
  const p = (async () => {
    for (const url of urls) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const css = await res.text();
        const el = document.createElement("style");
        el.dataset.font = name;
        el.textContent = css;
        document.head.appendChild(el);
        loaded.add(name);
        return true;
      } catch {
        /* следующий вариант */
      }
    }
    return false;
  })();
  loading.set(name, p);
  return p;
}

/** Если fontFamily — Google-шрифт из списка пользователя, подгрузить его. */
export function ensureFontsFor(families: (string | undefined)[], googleFonts: string[]) {
  for (const f of families) {
    if (!f) continue;
    const name = f.replace(/^'|'$/g, "");
    if (googleFonts.includes(name)) loadGoogleFont(name);
  }
}

export async function listSystemFonts(): Promise<string[] | null> {
  if (!window.queryLocalFonts) return null;
  try {
    const fonts = await window.queryLocalFonts();
    return [...new Set(fonts.map((f) => f.family))].sort((a, b) => a.localeCompare(b));
  } catch {
    return null;
  }
}
