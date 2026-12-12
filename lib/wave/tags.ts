// Метки «Моей волны»: жанр, настроение, занятие, язык. В данных трека лежат короткие ключи.
export type TagGroup = "genre" | "mood" | "when" | "lang";

interface Tag {
  label: string;
  group: TagGroup;
  /** Начала слов, по которым метку узнаём в описании своими словами */
  words: string;
}

const t = (group: TagGroup, label: string, words: string): Tag => ({ label, group, words });

export const TAGS = {
  pop: t("genre", "Поп", "поп попс pop"),
  rap: t("genre", "Рэп", "рэп реп хип-хоп хипхоп rap hip-hop трэп треп"),
  rock: t("genre", "Рок", "рок rock"),
  metal: t("genre", "Метал", "метал metal"),
  punk: t("genre", "Панк", "панк punk эмо emo"),
  alt: t("genre", "Альтернатива", "альтернатив alternative"),
  indie: t("genre", "Инди", "инди indie"),
  electro: t("genre", "Электроника", "электрон electro edm техно techno транс"),
  dance: t("genre", "Танцевальная", "танцевальн dance хаус house клубн диско disco"),
  hyper: t("genre", "Гиперпоп", "гиперпоп хайперпоп hyperpop"),
  phonk: t("genre", "Фонк", "фонк phonk"),
  dnb: t("genre", "Драм-н-бейс", "драм drum dnb джангл джерси jersey"),
  kpop: t("genre", "K-pop", "k-pop kpop кпоп к-поп корей"),
  rnb: t("genre", "R&B и соул", "r&b rnb соул soul"),
  jazz: t("genre", "Джаз", "джаз jazz босса свинг"),
  lofi: t("genre", "Лоу-фай", "лоу-фай лоуфай lofi lo-fi"),
  classic: t("genre", "Классика", "классик classical симфон оркестр скрипк фортепиан"),
  screen: t("genre", "Из кино и игр", "саундтрек кино фильм мультфильм игр soundtrack аниме"),
  retro: t("genre", "Ретро", "ретро retro восьмидесят шестидесят старая старые"),
  xmas: t("genre", "Новогодняя", "новогод рождеств зимн christmas"),
  folk: t("genre", "Фолк и кантри", "фолк народн кантри folk country шансон"),
  latin: t("genre", "Латино", "латин latin реггетон испанск"),

  up: t("mood", "Бодрая", "бодр энергичн драйв заряж мощн"),
  happy: t("mood", "Весёлая", "весел радост позитив смешн светл"),
  calm: t("mood", "Спокойная", "спокойн тих мягк расслаб нежн уютн"),
  sad: t("mood", "Грустная", "груст печаль тоск плак меланхол"),
  love: t("mood", "Романтичная", "романт любов влюбл"),
  dreamy: t("mood", "Мечтательная", "мечтат воздушн атмосферн"),
  bold: t("mood", "Дерзкая", "дерзк уверенн наглая нагло пафос стильн"),
  angry: t("mood", "Злая", "злая злой агресс жёстк"),
  dark: t("mood", "Мрачная", "мрачн темн жутк тёмн"),
  nostalgia: t("mood", "Ностальгия", "ностальг воспомин детств"),

  wake: t("when", "Просыпаюсь", "просып утр завтрак"),
  road: t("when", "В дороге", "дорог поездк машин путь едем ехать метро поезд"),
  work: t("when", "Работаю", "работ фон"),
  study: t("when", "Учусь", "учеб уч домашк читать сосредоточ"),
  sport: t("when", "Тренируюсь", "спорт тренир зал бег качал"),
  walk: t("when", "Гуляю", "гуля прогул"),
  party: t("when", "Вечеринка", "вечерин туса тусов танцев праздн"),
  game: t("when", "Играю", "игра играю гейм"),
  chores: t("when", "Убираюсь", "убор убира готов кухн"),
  ready: t("when", "Собираюсь", "собира макияж наряд"),
  relax: t("when", "Отдыхаю", "отдых отдохн вечер ванн"),
  sleep: t("when", "Засыпаю", "засып засн сон спать усну уснуть"),
  night: t("when", "Ночью", "ночь ночн"),

  ru: t("lang", "Русский", "русск"),
  en: t("lang", "Иностранный", "иностр английск зарубеж"),
  inst: t("lang", "Без слов", "инструментал минус"),
} as const;

export type TagId = keyof typeof TAGS;
export const TAG_IDS = Object.keys(TAGS) as TagId[];
export const GROUPS: [TagGroup, string][] = [
  ["mood", "Настроение"],
  ["when", "Занятие"],
  ["genre", "Жанр"],
  ["lang", "Язык"],
];
/** Что лежит в TrackMeta.tags */
export interface TrackTags {
  /** Метки, проверенные пользователем */
  t?: TagId[];
  /** Описание своими словами */
  note?: string;
  /** Жанры из каталога */
  g?: TagId[];
  /** Измерения звука, lib/wave/analyze.ts */
  f?: number[];
  /** Автопоиск уже был — не повторяем при каждом запуске */
  tried?: boolean;
}
export const idsOf = (g: TagGroup) => TAG_IDS.filter((id) => TAGS[id].group === g);
export const isTag = (x: unknown): x is TagId => typeof x === "string" && Object.hasOwn(TAGS, x);

const plain = (s: string) => s.toLowerCase().replace(/ё/g, "е");

/** «Бодрая, для поездки ночью» → метки. Отрицания («не грустная») пропускаем. */
export function tagsFromText(text: string): TagId[] {
  const words = plain(text).match(/[a-zа-я0-9&-]+/g) ?? [];
  const out = new Set<TagId>();
  words.forEach((w, i) => {
    if (words[i - 1] === "не" || words[i - 1] === "без") {
      if (words[i - 1] === "без" && /^(слов|голос|текст)/.test(w)) out.add("inst");
      return;
    }
    for (const id of TAG_IDS)
      for (const stem of plain(TAGS[id].words).split(" ")) {
        // короткие корни — только целым словом: «рок» не должен находиться в «рокировке»
        if (stem.length <= 4 ? w === stem || (w.startsWith(stem) && w.length <= stem.length + 3) : w.startsWith(stem)) out.add(id);
      }
  });
  return [...out];
}
