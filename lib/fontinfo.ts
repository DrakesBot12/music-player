/**
 * Что за шрифт лежит в файле: семейство, жирность (или диапазон у вариативного), курсив.
 * Читаем таблицы name / OS/2 / fvar из ttf, otf, woff и woff2.
 * Если файл не разобрался — догадываемся по имени файла.
 */

export interface FontInfo {
  family: string;
  /** "400" для обычного файла, "100 900" для вариативного */
  weight: string;
  style: "normal" | "italic";
  variable: boolean;
}

type Tables = Map<string, DataView>;

const WEIGHTS: [RegExp, number][] = [
  [/hairline|thin/i, 100],
  [/extra[-_ ]?light|ultra[-_ ]?light/i, 200],
  [/light/i, 300],
  [/semi[-_ ]?bold|demi[-_ ]?bold/i, 600],
  [/extra[-_ ]?bold|ultra[-_ ]?bold/i, 800],
  [/black|heavy/i, 900],
  [/bold/i, 700],
  [/medium/i, 500],
];

const STYLE_TAIL =
  /(?:([-_ ]+)|(?<=[a-z0-9\]]))(variablefont[\w,]*|variable|\[[^\]]*\]|italic|oblique|hairline|thin|extra[-_ ]?light|ultra[-_ ]?light|light|regular|normal|book|medium|semi[-_ ]?bold|demi[-_ ]?bold|extra[-_ ]?bold|ultra[-_ ]?bold|bold|black|heavy)$/i;

/**
 * Отрезать с конца имени слова начертания: «Inter-ExtraBoldItalic» → «Inter».
 * Слитное слово отрезаем, только если оно с большой буквы (ExtraBold, но не «Playbold»).
 * keep — какие слова оставить (например, «Black» в «Archivo Black»).
 */
function stripStyle(name: string, keep?: (word: string) => boolean): string {
  let s = name.trim();
  for (let i = 0; i < 6; i++) {
    const m = s.match(STYLE_TAIL);
    if (!m || m.index === undefined) break;
    const word = m[2];
    if (!m[1] && !/^[A-Z[]/.test(word)) break;
    if (keep?.(word)) break;
    const rest = s.slice(0, m.index).replace(/[-_ ]+$/, "");
    if (!rest) break;
    s = rest;
  }
  return s;
}

const weightOfWord = (w: string) => {
  for (const [re, n] of WEIGHTS) if (re.test(w)) return n;
  return /regular|normal|book/i.test(w) ? 400 : 0;
};

const weightFromName = (stem: string) => {
  // берём слово жирности в «хвосте» имени, а не в названии семейства («Playbold-Regular» — 400)
  const tail = stem.slice(stripStyle(stem).length);
  return weightOfWord(tail) || 400;
};

/** Разбор по имени файла: «Inter-BoldItalic.ttf», «Inter-VariableFont_wght.ttf». */
export function guessFromName(fileName: string, variable?: boolean): FontInfo {
  const stem = fileName.replace(/\.[^.]+$/, "");
  const isVar = variable ?? /variable|\[[^\]]*wght[^\]]*\]/i.test(stem);
  const family = stripStyle(stem);
  const tail = stem.slice(family.length);
  return {
    family,
    weight: isVar ? "100 900" : String(weightFromName(stem)),
    style: /italic|oblique/i.test(tail) ? "italic" : "normal",
    variable: isVar,
  };
}

// ── чтение контейнеров ────────────────────────────────────────────

function sfntTables(buf: ArrayBuffer, base = 0): Tables {
  const v = new DataView(buf);
  const n = v.getUint16(base + 4);
  const out: Tables = new Map();
  for (let i = 0; i < n; i++) {
    const r = base + 12 + i * 16;
    const off = v.getUint32(r + 8);
    const len = v.getUint32(r + 12);
    if (off + len <= buf.byteLength) out.set(tag(v, r), new DataView(buf, off, len));
  }
  return out;
}

async function inflate(data: Uint8Array, format: "deflate" | "brotli"): Promise<ArrayBuffer> {
  const ds = new DecompressionStream(format as CompressionFormat);
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(ds);
  return new Response(stream).arrayBuffer();
}

async function woffTables(buf: ArrayBuffer): Promise<Tables> {
  const v = new DataView(buf);
  const n = v.getUint16(12);
  const out: Tables = new Map();
  for (let i = 0; i < n; i++) {
    const r = 44 + i * 20;
    const t = tag(v, r);
    if (!["name", "OS/2", "fvar"].includes(t)) continue;
    const off = v.getUint32(r + 4);
    const comp = v.getUint32(r + 8);
    const orig = v.getUint32(r + 12);
    const raw = new Uint8Array(buf, off, comp);
    out.set(t, comp < orig ? new DataView(await inflate(raw, "deflate")) : new DataView(buf, off, comp));
  }
  return out;
}

// Таблицы, которые woff2 кодирует номером вместо имени (спецификация WOFF2, 5.1)
const WOFF2_TAGS =
  "cmap head hhea hmtx maxp name OS/2 post cvt  fpgm glyf loca prep CFF  VORG EBDT EBLC gasp hdmx kern LTSH PCLT VDMX vhea vmtx BASE GDEF GPOS GSUB EBSC JSTF MATH CBDT CBLC COLR CPAL SVG  sbix acnt avar bdat bloc bsln cvar fdsc feat fmtx fvar gvar hsty just lcar mort morx opbd prop trak Zapf Silf Glat Gloc Feat Sill"
    .match(/.{4}\s?/g)!
    .map((s) => s.slice(0, 4));

function base128(v: DataView, p: { o: number }) {
  let n = 0;
  for (let i = 0; i < 5; i++) {
    const b = v.getUint8(p.o++);
    n = n * 128 + (b & 0x7f);
    if (!(b & 0x80)) return n;
  }
  throw new Error("woff2: длина таблицы");
}

/** woff2: каталог читается сразу; сами таблицы — только если браузер умеет brotli. */
async function woff2Tables(buf: ArrayBuffer): Promise<{ tags: Set<string>; tables: Tables | null }> {
  const v = new DataView(buf);
  const n = v.getUint16(12);
  const compLen = v.getUint32(20);
  const p = { o: 48 };
  const dir: { t: string; len: number }[] = [];
  for (let i = 0; i < n; i++) {
    const flags = v.getUint8(p.o++);
    let t: string;
    if ((flags & 0x3f) === 0x3f) {
      t = tag(v, p.o);
      p.o += 4;
    } else t = WOFF2_TAGS[flags & 0x3f];
    const orig = base128(v, p);
    const ver = flags >> 6;
    const transformed = t === "glyf" || t === "loca" ? ver === 0 : ver !== 0;
    const len = transformed ? base128(v, p) : orig;
    dir.push({ t, len });
  }
  const tags = new Set(dir.map((d) => d.t));
  if (v.getUint32(4) === 0x74746366) return { tags, tables: null }; // коллекция — не разбираем
  try {
    const data = await inflate(new Uint8Array(buf, p.o, compLen), "brotli");
    const tables: Tables = new Map();
    let off = 0;
    for (const d of dir) {
      if (["name", "OS/2", "fvar"].includes(d.t) && off + d.len <= data.byteLength) tables.set(d.t, new DataView(data, off, d.len));
      off += d.len;
    }
    return { tags, tables };
  } catch {
    return { tags, tables: null };
  }
}

const tag = (v: DataView, o: number) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));

// ── чтение таблиц ─────────────────────────────────────────────────

function nameOf(t: DataView | undefined): string | null {
  if (!t) return null;
  const count = t.getUint16(2);
  const strings = t.getUint16(4);
  const found: Record<number, string> = {};
  for (let i = 0; i < count; i++) {
    const r = 6 + i * 12;
    const platform = t.getUint16(r);
    const lang = t.getUint16(r + 4);
    const id = t.getUint16(r + 6);
    if (id !== 1 && id !== 16) continue;
    const len = t.getUint16(r + 8);
    const off = strings + t.getUint16(r + 10);
    if (off + len > t.byteLength) continue;
    let s = "";
    if (platform === 3 || platform === 0) {
      for (let j = 0; j + 1 < len; j += 2) s += String.fromCharCode(t.getUint16(off + j));
    } else if (platform === 1) {
      for (let j = 0; j < len; j++) s += String.fromCharCode(t.getUint8(off + j));
    } else continue;
    // английская запись (0x409 / 0) важнее остальных
    const english = (platform === 3 && lang === 0x409) || (platform === 1 && lang === 0);
    if (s.trim() && (english || !found[id])) found[id] = s.trim();
  }
  return found[16] || found[1] || null;
}

function wghtRange(t: DataView | undefined): [number, number] | null {
  if (!t) return null;
  const axesOff = t.getUint16(4);
  const count = t.getUint16(8);
  const size = t.getUint16(10);
  for (let i = 0; i < count; i++) {
    const r = axesOff + i * size;
    if (tag(t, r) !== "wght") continue;
    const min = Math.round(t.getInt32(r + 4) / 65536);
    const max = Math.round(t.getInt32(r + 12) / 65536);
    return [Math.max(1, Math.min(min, max)), Math.min(1000, Math.max(min, max))];
  }
  return null;
}

/** Разобрать файл шрифта. Никогда не бросает: в худшем случае — догадка по имени. */
export async function parseFontInfo(fileName: string, buf: ArrayBuffer): Promise<FontInfo> {
  const guess = guessFromName(fileName);
  try {
    const v = new DataView(buf);
    const sig = v.getUint32(0);
    let tables: Tables;
    if (sig === 0x00010000 || sig === 0x4f54544f || sig === 0x74727565) tables = sfntTables(buf);
    else if (sig === 0x74746366) tables = sfntTables(buf, v.getUint32(12)); // .ttc — первый шрифт
    else if (sig === 0x774f4646) tables = await woffTables(buf);
    else if (sig === 0x774f4632) {
      const r = await woff2Tables(buf);
      if (!r.tables) {
        const isVar = r.tags.has("fvar");
        const g = guessFromName(fileName, isVar);
        return isVar ? { ...g, weight: "1 1000" } : g;
      }
      tables = r.tables;
    } else return guess;

    const os2 = tables.get("OS/2");
    const range = wghtRange(tables.get("fvar"));
    const weightClass = os2 && os2.byteLength >= 6 ? os2.getUint16(4) : 0;
    const italic = (os2 && os2.byteLength >= 64 ? (os2.getUint16(62) & 1) === 1 : false) || guess.style === "italic";
    // У вариативного nameID 1 бывает именем начертания по умолчанию («Manrope ExtraLight»).
    // У обычного отрезаем слово, только если оно совпадает с его жирностью: «Archivo Black» (400) остаётся.
    const named = nameOf(tables.get("name"));
    const family = named
      ? stripStyle(named, (w) => {
          if (/italic|oblique/i.test(w) || range) return false;
          const n = weightOfWord(w);
          return !n || n !== (weightClass || 400);
        })
      : guess.family;
    return {
      family,
      weight: range ? `${range[0]} ${range[1]}` : weightClass >= 1 && weightClass <= 1000 ? String(weightClass) : guess.weight,
      style: italic ? "italic" : "normal",
      variable: !!range,
    };
  } catch {
    return guess;
  }
}
