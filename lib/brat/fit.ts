// Раскладка brat-текста: за один проход подбираем разбиение на строки и размер шрифта.
// В оригинальном генераторе размер ищется перебором по DOM на каждое нажатие (textFit),
// а ромб строится по числу слов и ломается, если оно не квадрат. Здесь ширины меряются
// один раз через canvas, а ромб строится по реальной ширине строк в пикселях.

export interface BratRow {
  words: string[];
  /** ширина строки при размере 100px (без растяжения) */
  width: number;
  /** размер шрифта этой строки (у stack у каждой строки свой) */
  size: number;
}

export interface BratLayout {
  rows: BratRow[];
  /** базовый размер шрифта, px */
  size: number;
  /** межстрочный интервал (em): не меньше темы и такой, чтобы буквы соседних строк не наезжали */
  lineHeight: number;
}

const canvas = typeof document !== "undefined" ? document.createElement("canvas") : null;
const ctx = canvas?.getContext("2d") ?? null;

/** Раскрыть var(--x) из CSS в реальные имена семейств (canvas не понимает переменные). */
export function resolveFontFamily(font: string): string {
  if (typeof document === "undefined") return font;
  const css = getComputedStyle(document.documentElement);
  return font.replace(/var\((--[\w-]+)\)/g, (_, name) => css.getPropertyValue(name).trim() || "sans-serif");
}

function measurer(family: string, weight: number, letterSpacingEm: number) {
  const fam = resolveFontFamily(family);
  const cache = new Map<string, number>();
  return (text: string) => {
    const hit = cache.get(text);
    if (hit != null) return hit;
    if (!ctx) return text.length * 50;
    ctx.font = `${weight} 100px ${fam}`;
    const w = ctx.measureText(text).width + text.length * letterSpacingEm * 100;
    cache.set(text, w);
    return w;
  };
}

/**
 * Сколько по высоте занимают буквы (в долях размера шрифта): надстрочные знаки (Ё, Й, ударения)
 * сверху и хвосты (Д, Щ, Ц, g, y) снизу. Расстояние между базовыми линиями строк должно быть
 * не меньше «хвост верхней + верх нижней», иначе строки наезжают друг на друга.
 */
function inkHeight(text: string, family: string, weight: number): number {
  if (!ctx || !text) return 0;
  ctx.font = `${weight} 100px ${resolveFontFamily(family)}`;
  const m = ctx.measureText(text);
  if (!m.actualBoundingBoxAscent && !m.actualBoundingBoxDescent) return 0;
  return (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) / 100;
}

/** Разбить на r строк с минимальной максимальной шириной (ДП, слов немного). */
function balancedRows(widths: number[], space: number, r: number): number[][] {
  const n = widths.length;
  const pre = [0];
  for (const w of widths) pre.push(pre[pre.length - 1] + w);
  const rowW = (i: number, j: number) => pre[j] - pre[i] + space * (j - i - 1); // слова [i, j)
  const INF = 1e12;
  const dp = Array.from({ length: r + 1 }, () => new Array(n + 1).fill(INF));
  const cut = Array.from({ length: r + 1 }, () => new Array(n + 1).fill(0));
  dp[0][0] = 0;
  for (let k = 1; k <= r; k++) {
    for (let j = k; j <= n; j++) {
      for (let i = k - 1; i < j; i++) {
        const v = Math.max(dp[k - 1][i], rowW(i, j));
        if (v < dp[k][j]) {
          dp[k][j] = v;
          cut[k][j] = i;
        }
      }
    }
  }
  const rows: number[][] = [];
  let j = n;
  for (let k = r; k >= 1; k--) {
    const i = cut[k][j];
    rows.unshift(Array.from({ length: j - i }, (_, x) => i + x));
    j = i;
  }
  return rows;
}

/** Ромб: ширины строк растут к середине и убывают к краям. Строим по пикселям. */
function diamondRows(widths: number[], space: number): number[][] {
  const n = widths.length;
  if (n <= 2) return widths.map((_, i) => [i]);
  const total = widths.reduce((a, b) => a + b, 0) + space * (n - 1);
  let best: number[][] = [];
  let bestScore = Infinity;
  for (let r = 3; r <= Math.min(n, 9); r += 2) {
    const mid = (r - 1) / 2;
    const profile = Array.from({ length: r }, (_, k) => 1 - Math.abs(k - mid) / (mid + 1));
    const sum = profile.reduce((a, b) => a + b, 0);
    const targets = profile.map((p) => (p / sum) * total);
    // жадно набираем строки до целевой ширины
    const rows: number[][] = [];
    let i = 0;
    for (let k = 0; k < r && i < n; k++) {
      const row: number[] = [i];
      let w = widths[i++];
      const left = r - k - 1;
      while (i < n && n - i > left) {
        const add = space + widths[i];
        if (Math.abs(w + add - targets[k]) > Math.abs(w - targets[k])) break;
        w += add;
        row.push(i++);
      }
      rows.push(row);
    }
    if (i < n) rows[rows.length - 1].push(...Array.from({ length: n - i }, (_, x) => i + x));
    // оценка: насколько ширины похожи на ромб
    const rw = rows.map((row) => row.reduce((a, j) => a + widths[j], 0) + space * (row.length - 1));
    const maxW = Math.max(...rw);
    let score = 0;
    rw.forEach((w, k) => {
      const want = profile[k] / Math.max(...profile);
      score += Math.pow(w / maxW - want, 2);
    });
    score += rows.length < 3 ? 1 : 0;
    if (score < bestScore) {
      bestScore = score;
      best = rows;
    }
  }
  return best;
}

/**
 * Отдельно стоящие знаки («—», «-», «!», «…», «(», «)») не должны становиться отдельным «словом»:
 * тире и закрывающие знаки остаются в конце предыдущей строки («ты —» / «мишень»),
 * открывающие скобки и кавычки уходят к следующему слову. Склеиваем неразрывным пробелом.
 */
const LONE_MARK = /^[\p{P}\p{S}]+$/u;
const OPENING = /^[(«"„[{]+$/;
function glueLoneMarks(tokens: string[]): string[] {
  const out: string[] = [];
  let carry = "";
  for (const t of tokens) {
    if (LONE_MARK.test(t)) {
      if (OPENING.test(t)) carry += t;
      else if (out.length) out[out.length - 1] += " " + t;
      else carry += t + " ";
      continue;
    }
    out.push(carry + t);
    carry = "";
  }
  if (carry) {
    if (out.length) out[out.length - 1] += " " + carry.trim();
    else out.push(carry.trim());
  }
  return out;
}

export function layoutBrat(
  text: string,
  opts: {
    width: number;
    height: number;
    family: string;
    weight: number;
    letterSpacing?: number;
    lineHeight: number;
    stretch: number;
    layout: "justify" | "diamond" | "center" | "stack";
    maxRows?: number;
  },
): BratLayout {
  const measure = measurer(opts.family, opts.weight, opts.letterSpacing ?? 0);
  const isCJK = /[぀-ヿ㐀-鿿가-힯]/.test(text) && !/\s/.test(text.trim());
  const words = isCJK ? Array.from(text.trim()) : glueLoneMarks(text.trim().split(/\s+/).filter(Boolean));
  if (!words.length) return { rows: [], size: 0, lineHeight: opts.lineHeight };
  const widths = words.map(measure);
  const space = isCJK ? 0 : measure(" ");
  const W = opts.width / opts.stretch;
  const H = opts.height;
  // небольшой зазор 0.04em, чтобы буквы не касались
  const lh = Math.max(opts.lineHeight, inkHeight(words.join(" "), opts.family, opts.weight) + 0.04);

  const toRows = (idx: number[][]): BratRow[] =>
    idx.map((row) => ({
      words: row.map((i) => words[i]),
      width: row.reduce((a, i) => a + widths[i], 0) + space * (row.length - 1),
      size: 0,
    }));

  if (opts.layout === "stack") {
    // каждое слово — своя строка, растянутая на всю ширину; затем общий масштаб по высоте
    const rows = toRows(words.map((_, i) => [i]));
    rows.forEach((r) => (r.size = (W / r.width) * 100));
    const totalH = rows.reduce((a, r) => a + r.size * lh, 0);
    const k = Math.min(1, H / totalH);
    rows.forEach((r) => (r.size *= k));
    return { rows, size: Math.max(...rows.map((r) => r.size)), lineHeight: lh };
  }

  if (opts.layout === "diamond") {
    const rows = toRows(diamondRows(widths, space));
    const maxW = Math.max(...rows.map((r) => r.width));
    const size = Math.min((W / maxW) * 100, H / (rows.length * lh));
    rows.forEach((r) => (r.size = size));
    return { rows, size, lineHeight: lh };
  }

  // justify / center: перебираем число строк, берём самый крупный шрифт
  let best: BratLayout = { rows: [], size: 0, lineHeight: lh };
  let bestScore = -Infinity;
  const maxRows = Math.min(words.length, opts.maxRows ?? 6);
  for (let r = 1; r <= maxRows; r++) {
    const rows = toRows(balancedRows(widths, space, r));
    const maxW = Math.max(...rows.map((x) => x.width));
    const size = Math.min((W / maxW) * 100, H / (r * lh));
    // Для justify слегка поощряем блок, близкий к квадрату, — как на обложке brat.
    const blockH = r * lh * size;
    const squareness = opts.layout === "justify" ? 1 - Math.min(0.25, Math.abs(blockH - W) / (W * 4)) : 1;
    const score = size * squareness;
    if (score > bestScore) {
      bestScore = score;
      rows.forEach((x) => (x.size = size));
      best = { rows, size, lineHeight: lh };
    }
  }
  return best;
}
