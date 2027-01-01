// Общие типы приложения.
import type { TrackTags } from "./wave/tags";

export type LyricsMode = "line" | "word";
export type LineTransition = "scale" | "fade" | "slide";
export type KaraokeStyle = "sweep" | "current";
export type TextCase = "none" | "uppercase" | "lowercase" | "capitalize";
/** Обработка звука: пространство или устройство, через которое будто играет музыка */
export type SoundFx = "off" | "room" | "car" | "stadium" | "water" | "radio" | "phone" | "hall";
export type TextAlign = "left" | "center" | "right";

export type BratTheme =
  | "green"
  | "white"
  | "black"
  | "red"
  | "strike"
  | "blue"
  | "neon"
  | "stack";

export interface BratOptions {
  theme: BratTheme;
  /** Горизонтальное растяжение, 0.6–1.6 */
  stretch: number;
  /** Размытие, px */
  blur: number;
  /** Свои цвета поверх темы (пусто — цвета темы) */
  bg?: string;
  color?: string;
  /** Свой шрифт поверх темы */
  fontFamily?: string;
  /** Откуда фон: цвет темы, цвет обложки, свой цвет (bg) или фон трека (картинка/видео). Пусто — «color», если задан bg, иначе «theme». */
  bgMode?: "theme" | "cover" | "color" | "media";
  /** Живой фон — пятна цветов обложки под текстом. Пусто — только у тем со свечением. */
  live?: boolean;
  /** Регистр: как в теме, ЗАГЛАВНЫЕ или строчные */
  textCase?: "theme" | "upper" | "lower";
}

/** Оформление текста. Все поля необязательны: недостающие берутся по цепочке трек → исполнитель → общий стиль. */
export interface LyricStyle {
  display?: "lyrics" | "brat";
  fontFamily?: string;
  fontWeight?: number;
  italic?: boolean;
  /** Размер текущей строки, px при высоте экрана 1080 (масштабируется) */
  fontSize?: number;
  letterSpacing?: number; // em
  lineHeight?: number;
  textCase?: TextCase;
  align?: TextAlign;
  color?: string; // активная строка / подсвеченное слово
  dimColor?: string; // неактивные строки
  dimOpacity?: number; // 0–1, яркость соседних строк
  activeScale?: number; // во сколько раз активная строка крупнее
  inactiveBlur?: number; // px
  shadow?: number; // 0–1, сила тени
  shadowColor?: string;
  strokeWidth?: number; // px
  strokeColor?: string;
  transition?: LineTransition;
  transitionMs?: number;
  karaoke?: KaraokeStyle;
  beatPulse?: boolean;
  /** Скорость воспроизведения, 0.5–2 (текст идёт по времени трека и не сбивается) */
  speed?: number;
  /** При ускорении сохранять тон голоса (иначе — как speed up: выше и быстрее) */
  keepPitch?: boolean;
  /** Обработка звука и её сила 0–1 */
  fx?: SoundFx;
  fxLevel?: number;
  background?: "cover" | "color";
  backgroundColor?: string;
  visualizer?: boolean;
  brat?: BratOptions;
}

/** Стиль отдельной строки или слова (расширенный редактор). */
export type PartStyle = Pick<
  LyricStyle,
  | "fontFamily"
  | "fontWeight"
  | "italic"
  | "color"
  | "letterSpacing"
  | "textCase"
  | "strokeWidth"
  | "strokeColor"
> & { scale?: number };

export interface TrackStyleOverrides {
  /** ключ — индекс строки */
  lines?: Record<string, PartStyle>;
  /** ключ — `${строка}:${слово}` */
  words?: Record<string, PartStyle>;
}

export type BackgroundSpec =
  | { kind: "file"; file: string; media: "video" | "image" }
  | { kind: "youtube"; videoId: string; start: number; end: number };

/** Содержимое track.json в папке трека. */
export interface TrackMeta {
  version: 1;
  title: string;
  artist: string;
  album?: string;
  duration?: number;
  addedAt: number;
  /** Средний цвет обложки (кэш) */
  color?: string;
  /** Три цвета обложки для живого фона (кэш) */
  palette?: string[];
  lyricsMode?: LyricsMode;
  /** Сдвиг всего текста, секунды (+ — текст позже) */
  lyricsOffset?: number;
  /** Текст уже искали в интернете автоматически (чтобы не искать при каждом запуске) */
  lyricsAutoSearched?: boolean;
  /** Скрыть текст и показывать только обложку */
  lyricsHidden?: boolean;
  background?: BackgroundSpec | null;
  /** Цвет, в который уходит фон на паузе (пусто — средний цвет обложки) */
  pauseColor?: string;
  style?: LyricStyle;
  overrides?: TrackStyleOverrides;
  /** Метки и измерения звука для «Моей волны» */
  tags?: TrackTags;
  /** Что меняли руками и когда: при переносе побеждает более поздняя правка (lib/library/mergeMeta.ts) */
  edits?: Record<string, number>;
  /** На кассете есть наклейки (сами они — в stickers.json рядом) */
  stickers?: boolean;
}

/** Трек в памяти: track.json + найденные файлы папки. */
export interface Track extends TrackMeta {
  id: string; // имя папки
  audioFile: string;
  coverFile?: string;
  hasLyrics: boolean;
  backgroundFile?: string;
  /** Есть текст без таймингов (облако: lyrics.txt) */
  hasPlainLyrics?: boolean;
  /** Облако: версия файлов трека, сбрасывает кэш после замены обложки, текста, фона */
  rev?: number;
}

export interface Playlist {
  id: string;
  name: string;
  trackIds: string[];
  createdAt: number;
  /** Треки из импортированного списка, которых нет в библиотеке */
  missing?: { title: string; artist: string; duration?: number }[];
  /** Обложка: своя или из ЯМ (картинка data:, у старых импортов — ссылка); дальше — чей плейлист/альбом, откуда взят, что это */
  cover?: string;
  /** Какой была обложка в ЯМ — чтобы вернуть её после своей */
  coverYm?: string;
  owner?: string;
  source?: string;
  kind?: "album" | "playlist";
}

export interface StylePreset {
  id: string;
  name: string;
  style: LyricStyle;
}

export interface Settings {
  gapSeconds: number;
  crossfadeSeconds: number;
  eq: number[]; // 10 полос, дБ
  eqEnabled: boolean;
  volume: number;
  transcriberUrl: string;
  defaultStyle: LyricStyle;
}

/** Содержимое library.json в корне библиотеки. */
export interface LibraryData {
  version: 1;
  playlists: Playlist[];
  liked: string[]; // новые сверху
  disliked: string[]; // новые сверху; не попадают в автоматические подборки
  history: { id: string; at: number }[];
  presets: StylePreset[];
  artistStyles: Record<string, LyricStyle>;
  /** Google-шрифты, которые пользователь выбирал (грузим при запуске) */
  googleFonts: string[];
  settings: Settings;
}

export interface LyricWord {
  text: string; // с пробелом в конце, если он есть
  time: number;
  end: number;
}

export interface LyricLine {
  time: number;
  end: number;
  text: string;
  words?: LyricWord[];
}

export interface Lyrics {
  lines: LyricLine[];
  /** В файле есть пословная разметка */
  hasWordTiming: boolean;
  meta: Record<string, string>;
}
